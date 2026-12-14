export declare function safeErrorDetails(error: unknown): {
  code?: string;
  status?: number;
};
export declare function logSafeError(scope: string, operation: string, error: unknown): void;
export declare function describeSafeError(error: unknown): string;
