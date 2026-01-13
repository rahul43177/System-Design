declare module 'child_process' {
  export function execSync(command: string, options?: { encoding: 'utf-8' }): string;
}

