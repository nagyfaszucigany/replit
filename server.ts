import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

dotenv.config({ path: '.env.local' });
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const MAX_AGENT_FILES = 30;
const MAX_HISTORY_MESSAGES = 12;

app.use(express.json({ limit: '2mb' }));

let cachedApiKey = '';
let cachedAiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

function isTransientAgentError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const record = err as { status?: unknown; code?: unknown; message?: unknown };
  const status = typeof record.status === 'number' ? record.status : undefined;
  if (status !== undefined && [429, 500, 502, 503, 504].includes(status)) {
    return true;
  }
  const code = typeof record.code === 'string' ? record.code.toUpperCase() : '';
  if (['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'ABORT_ERR'].includes(code)) {
    return true;
  }
  const msg = err instanceof Error ? err.message : typeof record.message === 'string' ? record.message : '';
  return /\b(UNAVAILABLE|RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|INTERNAL)\b/.test(msg);
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

interface IncomingFileItem {
  name: string;
  language: string;
  content: string;
}

interface IncomingHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

app.post('/api/agent/chat', async (req: Request, res: Response) => {
  try {
    if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const mode = body.mode === 'plan' ? 'plan' : 'build';
    const fastMode = Boolean(body.fastMode);

    let files: IncomingFileItem[] = [];
    if (body.files !== undefined) {
      if (!Array.isArray(body.files)) {
        res.status(400).json({ error: 'files must be an array.' });
        return;
      }
      for (const raw of body.files.slice(0, MAX_AGENT_FILES)) {
        if (
          typeof raw !== 'object' ||
          raw === null ||
          typeof (raw as { name?: unknown }).name !== 'string' ||
          typeof (raw as { content?: unknown }).content !== 'string'
        ) {
          res.status(400).json({ error: 'Each workspace file entry must include string name and content.' });
          return;
        }
        const entry = raw as { name: string; language?: unknown; content: string };
        files.push({
          name: entry.name,
          language: typeof entry.language === 'string' ? entry.language : 'Text',
          content: entry.content,
        });
      }
    }

    let history: IncomingHistoryItem[] = [];
    if (body.history !== undefined) {
      if (!Array.isArray(body.history)) {
        res.status(400).json({ error: 'history must be an array.' });
        return;
      }
      for (const raw of body.history.slice(-MAX_HISTORY_MESSAGES)) {
        if (
          typeof raw !== 'object' ||
          raw === null ||
          typeof (raw as { text?: unknown }).text !== 'string' ||
          ((raw as { role?: unknown }).role !== 'user' &&
            (raw as { role?: unknown }).role !== 'assistant')
        ) {
          res.status(400).json({ error: 'Each history item must have role ("user" | "assistant") and string text.' });
          return;
        }
        const item = raw as { role: 'user' | 'assistant'; text: string };
        history.push({ role: item.role, text: item.text });
      }
    }

    // Deduplicate in case an older client sends the just-submitted prompt at the end of history
    const lastHistoryItem = history[history.length - 1];
    if (lastHistoryItem && lastHistoryItem.role === 'user' && lastHistoryItem.text.trim() === prompt) {
      history = history.slice(0, -1);
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured. Set GEMINI_API_KEY in .env or Secrets to chat with Agent.',
      });
      return;
    }

    // Send full complete file contents without slicing mid-file so Agent never writes truncated files
    const filesSummary = files
      .map((f) => `--- ${f.name} (${f.language}) ---\n${f.content}`)
      .join('\n\n');

    const historyText = history
      .map((m) => `${m.role === 'user' ? 'User' : 'Agent'}: ${m.text}`)
      .join('\n\n');

    const modeInstruction =
      mode === 'plan'
        ? 'The user is in Plan mode: provide a concise step-by-step plan before proposing edits.'
        : 'The user is in Build mode: give direct, actionable answers and complete file updates when code changes are requested.';

    const systemInstruction = `You are the Workspace IDE Agent. You help developers inspect, debug, and modify their project files.
${modeInstruction}
When proposing file updates or new files that the user can apply directly to their workspace, wrap the FULL complete file contents using this exact delimiter format (no outer markdown fences around delimiters):
<<<FILE:filename>>>
<full file content here>
<<<END_FILE>>>
Keep explanations concise, clear, and accurate based strictly on the workspace files provided.`;

    const fullPrompt = `${filesSummary ? `Current Workspace Files:\n${filesSummary}\n\n` : ''}${
      historyText ? `Conversation So Far:\n${historyText}\n\n` : ''
    }User Request: ${prompt}`;

    const callModel = async (modelName: string) =>
      ai.models.generateContent({
        model: modelName,
        contents: fullPrompt,
        config: {
          systemInstruction,
          ...(modelName === 'gemini-4-hydrogen'
            ? {
                thinkingConfig: {
                  thinkingLevel: fastMode ? ThinkingLevel.LOW : ThinkingLevel.HIGH,
                },
              }
            : {}),
        },
      });

    let response;
    let modelUsed = 'gemini-4-hydrogen';
    try {
      response = await callModel('gemini-4-hydrogen');
    } catch (primaryErr: unknown) {
      if (!isTransientAgentError(primaryErr)) throw primaryErr;
      modelUsed = 'gemini-3.5-flash-lite';
      response = await callModel('gemini-3.5-flash-lite');
    }

    const text = (response.text ?? '').trim();
    if (!text) {
      const finishReason = response.candidates?.[0]?.finishReason;
      res.status(502).json({
        error: finishReason
          ? `Agent returned an empty response (${finishReason}). Try rephrasing your request.`
          : 'Agent returned an empty response. Please try again.',
      });
      return;
    }

    res.json({ text, model: modelUsed });
  } catch (err: unknown) {
    let message =
      err instanceof Error ? err.message : 'Failed to reach Gemini Agent service.';
    try {
      const parsed = JSON.parse(message) as { error?: { message?: string } };
      if (parsed?.error?.message) {
        message = parsed.error.message;
      }
    } catch {
      // Keep original string if not JSON
    }
    const status =
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
  }
});

// JSON error-handling middleware for malformed JSON / oversized payloads / Express errors
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const errObj = typeof err === 'object' && err !== null ? (err as { type?: string; status?: number; message?: string }) : {};
  if (errObj.type === 'entity.too.large') {
    res.status(413).json({ error: 'Workspace payload exceeds the 2 MB request limit.' });
    return;
  }
  if (errObj.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }
  const status = typeof errObj.status === 'number' && errObj.status >= 400 && errObj.status < 600 ? errObj.status : 500;
  res.status(status).json({
    error: err instanceof Error ? err.message : 'Internal server error.',
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Workspace IDE server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Workspace IDE server:', err);
  process.exit(1);
});
