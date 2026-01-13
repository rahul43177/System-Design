declare module 'ioredis' {
  export type RedisOptions = {
    connectTimeout?: number;
    maxRetriesPerRequest?: number;
    lazyConnect?: boolean;
  };

  export default class Redis {
    constructor(url?: string, options?: RedisOptions);
    get(key: string): Promise<string | null>;
    set(key: string, value: string, mode: 'EX', ttlSeconds: number): Promise<'OK' | null>;
    set(key: string, value: string, mode: 'NX', mode2: 'EX', ttlSeconds: number): Promise<'OK' | null>;
    del(...keys: string[]): Promise<number>;
    incr(key: string): Promise<number>;
    rpush(key: string, value: string): Promise<number>;
    lrange(key: string, start: number, stop: number): Promise<string[]>;
    on(event: 'error' | 'connect', listener: (...args: unknown[]) => void): void;
  }
}


