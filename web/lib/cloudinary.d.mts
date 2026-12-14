export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  folder: string;
}

export declare class CloudinaryBusyError extends Error {
  readonly retryAfterSeconds: number;
}

export declare function cloudinaryConfig(env?: NodeJS.ProcessEnv): CloudinaryConfig;
export declare function missingCloudinary(env?: NodeJS.ProcessEnv): string[];
export declare function isCloudinaryUrl(value: string): boolean;
export declare function isTrustedMediaUrl(value: string, env?: NodeJS.ProcessEnv): boolean;
export declare function publicIdFrom(reference: string, env?: NodeJS.ProcessEnv): string;
export declare function uploadCloudImage(
  fileName: string,
  bytes: Buffer,
  contentType: string,
  env?: NodeJS.ProcessEnv,
  signal?: AbortSignal,
): Promise<{ url: string; publicId: string; bytes: number }>;
export declare function destroyCloudImage(
  reference: string,
  env?: NodeJS.ProcessEnv,
): Promise<boolean>;
export declare function remoteImageSize(url: string, env?: NodeJS.ProcessEnv): Promise<number>;
export declare function remoteImageExists(
  url: string,
  env?: NodeJS.ProcessEnv,
): Promise<boolean | null>;
