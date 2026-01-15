import type { Response } from "express";

export interface ProgressEmitter {
  emit: (phase: string, data: object) => void;
  complete: (results: object) => void;
  error: (message: string) => void;
}

export function createProgressEmitter(res: Response): ProgressEmitter {
  return {
    emit: (phase: string, data: object) => {
      const event = { phase, data, timestamp: Date.now() };
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    },
    complete: (results: object) => {
      res.write(`data: ${JSON.stringify({ phase: "complete", results, timestamp: Date.now() })}\n\n`);
      res.end();
    },
    error: (message: string) => {
      res.write(`data: ${JSON.stringify({ phase: "error", message, timestamp: Date.now() })}\n\n`);
      res.end();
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
