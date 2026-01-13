declare module 'express' {
  export type NextFunction = () => void;

  export type Request = {
    params: Record<string, string | undefined>;
    body: unknown;
    headers?: Record<string, string | string[] | undefined>;
    method?: string;
    url?: string;
    user?: { sub: string };
  };

  export type Response = {
    status(code: number): Response;
    json(body: unknown): Response;
    send(body?: unknown): Response;
    statusCode?: number;
    getHeader?(name: string): string | undefined;
    setHeader?(name: string, value: string): void;
    once?(event: string, cb: () => void): void;
  };

  export type RequestHandler = (req: Request, res: Response, next: NextFunction) => void;

  export type ExpressApp = {
    use(...handlers: Array<RequestHandler | unknown>): void;
    get(path: string, ...handlers: RequestHandler[]): void;
    post(path: string, ...handlers: RequestHandler[]): void;
    put(path: string, ...handlers: RequestHandler[]): void;
    delete(path: string, ...handlers: RequestHandler[]): void;
    listen(port: number, cb?: () => void): void;
  };

  type ExpressFactory = (() => ExpressApp) & {
    json(): unknown;
  };

  const express: ExpressFactory;
  export default express;
}


