import type { App } from '@modelcontextprotocol/ext-apps';

/** The result of a tool the view calls on the server. */
export type ToolResult = Awaited<ReturnType<App['callServerTool']>>;

/** The first text of a tool's result: what the server says, an error included. */
export function textOf(result: ToolResult): string | undefined {
    const text = result.content.find((content) => content.type === 'text');

    return text?.type === 'text' ? text.text : undefined;
}

export function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
