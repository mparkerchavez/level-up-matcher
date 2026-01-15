import type { Response } from "express";

export interface ProgressEmitter {
  emit: (phase: string, data: object) => void;
  complete: (results: object) => void;
  error: (message: string) => void;
}

export function createProgressEmitter(res: Response): ProgressEmitter {
  const safeWrite = (data: string): boolean => {
    try {
      if (!res.writableEnded && !res.destroyed) {
        res.write(data);
        return true;
      }
    } catch (e) {
      console.log("SSE write failed, client likely disconnected");
    }
    return false;
  };

  return {
    emit: (phase: string, data: object) => {
      const event = { phase, data, timestamp: Date.now() };
      safeWrite(`data: ${JSON.stringify(event)}\n\n`);
    },
    complete: (results: object) => {
      if (safeWrite(`data: ${JSON.stringify({ phase: "complete", results, timestamp: Date.now() })}\n\n`)) {
        try {
          res.end();
        } catch (e) {
          // Connection already closed
        }
      }
    },
    error: (message: string) => {
      if (safeWrite(`data: ${JSON.stringify({ phase: "error", message, timestamp: Date.now() })}\n\n`)) {
        try {
          res.end();
        } catch (e) {
          // Connection already closed
        }
      }
    },
  };
}

export function createNoOpEmitter(): ProgressEmitter {
  return {
    emit: () => {},
    complete: () => {},
    error: () => {},
  };
}
