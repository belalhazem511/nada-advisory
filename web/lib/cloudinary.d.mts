export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  folder: string;
}

export declare function cloudinaryConfig(env?: NodeJS.ProcessEnv): CloudinaryConfig;
export declare function missingCloudinary(env?: NodeJS.ProcessEnv): string[];
export declare function isCloudinaryUrl(value: string): boolean;
export declare function publicIdFrom(reference: string, env?: NodeJS.ProcessEnv): string;
export declare function uploadCloudImage(
  fileName: string,
  bytes: Buffer,
  contentType: string,
  env?: NodeJS.ProcessEnv,
): Promise<{ url: string; publicId: string; bytes: number }>;
export declare function destroyCloudImage(
  reference: string,
  env?: NodeJS.ProcessEnv,
): Promise<boolean>;
export declare function remoteImageSize(url: string): Promise<number>;
