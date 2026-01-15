import type { Response } from "express";
import { generateProgressMessage } from "./progressMessageGenerator";

export interface ProgressEmitter {
  emit: (phase: string, data: object) => Promise<void>;
  complete: (results: object) => void;
  error: (message: string) => void;
}

export function createProgressEmitter(res: Response): ProgressEmitter {
  const safeWrite = (data: string): boolean => {
    try {
      if (!res.writableEnded && !res.destroyed) {
        res.write(data);
        // Flush immediately to prevent buffering in proxies/iframes
        if (typeof (res as any).flush === 'function') {
          (res as any).flush();
        }
        return true;
      }
    } catch (e) {
      console.log("SSE write failed, client likely disconnected");
    }
    return false;
  };

  return {
    emit: async (phase: string, data: object) => {
      const message = await generateProgressMessage({ 
        phase, 
        data: data as Record<string, any> 
      });
      const event = { phase, data, message, timestamp: Date.now() };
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
    emit: async () => {},
    complete: () => {},
    error: () => {},
  };
}
