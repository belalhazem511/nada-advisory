export declare const MEDIA_NAME: RegExp;

export interface StoredMedia {
  fileName: string;
  contentType: string;
  byteLength: number;
  sha256: Buffer;
}

export declare function mediaRoot(env?: NodeJS.ProcessEnv): string;
export declare function mediaDir(env?: NodeJS.ProcessEnv): string;
export declare function assertMediaName(fileName: string): string;
export declare function contentTypeFor(fileName: string): string;
export declare function extForMime(mime: string): 'jpeg' | 'png' | 'webp';
export declare function isCanonicalBase64(value: string): boolean;
export declare function mediaPath(fileName: string, env?: NodeJS.ProcessEnv): string;
export declare function mediaUrl(fileName: string, env?: NodeJS.ProcessEnv): string;
export declare function ensureMediaRoot(env?: NodeJS.ProcessEnv): Promise<void>;
export declare function writeMedia(
  fileName: string,
  bytes: Buffer,
  env?: NodeJS.ProcessEnv,
): Promise<StoredMedia>;
export declare function readMedia(
  fileName: string,
  env?: NodeJS.ProcessEnv,
): Promise<Buffer | null>;
export declare function deleteMedia(
  fileName: string,
  env?: NodeJS.ProcessEnv,
): Promise<boolean>;
export declare function inspectMedia(
  fileName: string,
  env?: NodeJS.ProcessEnv,
): Promise<{ byteLength: number; sha256: Buffer } | null>;
