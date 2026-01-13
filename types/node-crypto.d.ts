declare module 'crypto' {
  export function randomUUID(): string;
  export function createHmac(alg: string, key: string): {
    update(data: string): { digest(encoding: 'base64'): string };
  };
}

declare const process: {
  env: Record<string, string | undefined>;
  pid: number;
};


