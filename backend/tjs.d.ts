// Minimal typing for the txiki.js runtime global and tjs:sqlite.
declare const tjs: any;

declare module 'tjs:sqlite' {
  export interface Statement {
    all(...args: any[]): any[];
    run(...args: any[]): void;
    finalize(): void;
  }
  export class Database {
    constructor(path?: string, options?: { create?: boolean; readOnly?: boolean });
    prepare(sql: string): Statement;
    exec(sql: string): void;
    close(): void;
    readonly inTransaction: boolean;
    transaction<A extends any[], R>(fn: (...args: A) => R): (...args: A) => R;
  }
}
