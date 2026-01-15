import type { Response } from "express";
import { generateProgressMessage } from "./progressMessageGenerator";

export interface ProgressEmitter {
  emit: (phase: string, data: object) => Promise<void>;
  complete: (results: object) => void;
  error: (message: string) => void;
  setUserInterests: (interests: string[]) => void;
  getUserInterests: () => string[];
}

export function createProgressEmitter(res: Response): ProgressEmitter {
  let userInterests: string[] = [];

  const safeWrite = (data: string): boolean => {
    try {
      if (!res.writableEnded && !res.destroyed) {
        res.write(data);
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
      const dataWithInterests = {
        ...(data as Record<string, any>),
        userInterests: userInterests,
      };
      const message = await generateProgressMessage({ 
        phase, 
        data: dataWithInterests 
      });
      const event = { phase, data, message, timestamp: Date.now() };
      safeWrite(`data: ${JSON.stringify(event)}\n\n`);
    },
    setUserInterests: (interests: string[]) => {
      userInterests = interests;
    },
    getUserInterests: () => userInterests,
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
  let userInterests: string[] = [];
  return {
    emit: async () => {},
    complete: () => {},
    error: () => {},
    setUserInterests: (interests: string[]) => {
      userInterests = interests;
    },
    getUserInterests: () => userInterests,
  };
}
