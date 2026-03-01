import { execSync } from 'child_process';
import type { OllamaTool } from './ollama.js';

export interface ToolResult {
  name: string;
  result: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: OllamaTool['function']['parameters'];
  execute: (args: Record<string, unknown>) => Promise<string>;
}

// Built-in tools
const builtinTools: ToolDefinition[] = [
  {
    name: 'calculator',
    description:
      'Evaluate a mathematical expression. Supports basic arithmetic, powers, and common math functions.',
    parameters: {
      type: 'object',
      properties: {
        expression: {
          type: 'string',
          description:
            'The mathematical expression to evaluate, e.g. "2 + 3 * 4" or "Math.sqrt(144)"',
        },
      },
      required: ['expression'],
    },
    execute: async (args) => {
      try {
        const expr = String(args.expression).replace(
          /[^0-9+\-*/().%\s^Math.sqrtpowlogsincostan]/g,
          '',
        );
        const result = Function(`"use strict"; return (${expr})`)();
        return `Result: ${result}`;
      } catch (e) {
        return `Error evaluating expression: ${e}`;
      }
    },
  },
  {
    name: 'shell_command',
    description:
      'Execute a safe shell command and return its output. Only read-only commands are allowed.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'The shell command to execute (read-only commands only)',
        },
      },
      required: ['command'],
    },
    execute: async (args) => {
      const cmd = String(args.command);
      // Block dangerous commands
      const forbidden = [
        'rm ',
        'rmdir',
        'dd ',
        'mkfs',
        'format',
        '> ',
        'sudo',
        'chmod',
        'chown',
        'kill',
      ];
      if (forbidden.some((f) => cmd.toLowerCase().includes(f))) {
        return 'Error: This command is not allowed for safety reasons.';
      }
      try {
        const output = execSync(cmd, {
          timeout: 10000,
          encoding: 'utf-8',
          maxBuffer: 1024 * 100,
        });
        return output.trim() || '(no output)';
      } catch (e: unknown) {
        return `Error: ${(e as Error).message}`;
      }
    },
  },
  {
    name: 'current_datetime',
    description: 'Get the current date and time.',
    parameters: {
      type: 'object',
      properties: {
        timezone: {
          type: 'string',
          description: 'Timezone identifier, e.g. "Asia/Ho_Chi_Minh" or "UTC"',
        },
      },
    },
    execute: async (args) => {
      const tz = String(args.timezone || 'UTC');
      try {
        return new Date().toLocaleString('en-US', {
          timeZone: tz,
          dateStyle: 'full',
          timeStyle: 'long',
        });
      } catch {
        return new Date().toISOString();
      }
    },
  },
  {
    name: 'read_file',
    description: 'Read the contents of a file at the given path.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'The file path to read',
        },
      },
      required: ['path'],
    },
    execute: async (args) => {
      try {
        const { readFileSync } = await import('fs');
        const content = readFileSync(String(args.path), 'utf-8');
        if (content.length > 5000) {
          return (
            content.substring(0, 5000) + '\n\n... (truncated, file too large)'
          );
        }
        return content;
      } catch (e: unknown) {
        return `Error reading file: ${(e as Error).message}`;
      }
    },
  },
];

export function getOllamaTools(): OllamaTool[] {
  return builtinTools.map((tool) => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

export function getToolDefinition(name: string): ToolDefinition | undefined {
  return builtinTools.find((t) => t.name === name);
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const tool = getToolDefinition(name);
  if (!tool) {
    return { name, result: `Error: Unknown tool "${name}"` };
  }
  const result = await tool.execute(args);
  return { name, result };
}

export function listTools(): { name: string; description: string }[] {
  return builtinTools.map((t) => ({
    name: t.name,
    description: t.description,
  }));
}
