declare module 'pg' {
  export class Pool {
    constructor(opts: { connectionString: string });
    connect(): Promise<{
      query: (text: string, params?: readonly unknown[]) => Promise<{ rows: any[] }>;
      release: () => void;
    }>;
    query(text: string, params?: readonly unknown[]): Promise<{ rows: any[] }>;
  }

  const pg: { Pool: typeof Pool };
  export default pg;
}



