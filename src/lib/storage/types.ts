export type StorageObject = {
  body: ReadableStream<Uint8Array>;
  size: number;
  contentType?: string;
};

export type StorageAdapter = {
  driver: "local" | "s3";
  durable: boolean;
  put(input: { key: string; data: Buffer; contentType: string }): Promise<void>;
  get(key: string): Promise<StorageObject | null>;
  stat(key: string): Promise<{ size: number } | null>;
  remove(key: string): Promise<void>;
};
