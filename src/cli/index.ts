#!/usr/bin/env node
import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { createInterface } from 'readline';
import { loadConfig } from '../core/config.js';
import { OllamaClient } from '../core/ollama.js';
import { SessionManager } from '../core/session.js';
import { getPersona, listPersonas } from '../core/persona.js';
import { RAGEngine } from '../core/rag.js';
import { getOllamaTools, executeTool, listTools } from '../core/tools.js';
import { closeDb } from '../core/db.js';

const config = loadConfig();
const ollama = new OllamaClient(config.ollama.host);
const sessions = new SessionManager(config.db.path);

const LOGO = `
${chalk.hex('#8B5CF6').bold('╔══════════════════════════════════════╗')}
${chalk.hex('#8B5CF6').bold('║')}  ${chalk.hex('#A78BFA')('🧠')} ${chalk.hex('#C4B5FD').bold('N O V A M I N D')}                ${chalk.hex('#8B5CF6').bold('║')}
${chalk.hex('#8B5CF6').bold('║')}  ${chalk.hex('#7C3AED').dim('AI Agent powered by Ollama')}         ${chalk.hex('#8B5CF6').bold('║')}
${chalk.hex('#8B5CF6').bold('╚══════════════════════════════════════╝')}
`;

// ── Main CLI ──────────────────────────────────────────────
const program = new Command();

program
  .name('novamind')
  .description('🧠 NovaMind — AI Agent powered by Ollama')
  .version('1.0.0');

// ── Chat command ──────────────────────────────────────────
program
  .command('chat')
  .description('Send a one-shot message to the AI')
  .argument('<prompt>', 'The question or prompt')
  .option('-m, --model <model>', 'Ollama model to use', config.ollama.model)
  .option('-p, --persona <persona>', 'Persona mode', config.defaultPersona)
  .option('--tools', 'Enable function calling / tool use', false)
  .option('--rag', 'Enable RAG (search ingested documents)', false)
  .action(
    async (
      prompt: string,
      opts: { model: string; persona: string; tools: boolean; rag: boolean },
    ) => {
      const spinner = ora({
        text: chalk.dim('Thinking...'),
        spinner: 'dots',
      }).start();

      try {
        const persona = getPersona(opts.persona);
        const session = sessions.createSession(opts.persona, opts.model);
        let systemPrompt = persona.systemPrompt;

        // RAG context
        if (opts.rag) {
          const rag = new RAGEngine(config.db.path, config.ollama.host);
          const chunks = await rag.search(prompt);
          if (chunks.length > 0) {
            systemPrompt += rag.buildRAGContext(chunks);
          }
        }

        sessions.addMessage(session.id, 'user', prompt);
        const messages = [
          { role: 'system' as const, content: systemPrompt },
          { role: 'user' as const, content: prompt },
        ];

        spinner.stop();
        process.stdout.write(
          chalk.hex(persona.color)(`${persona.emoji} ${persona.name}: `),
        );

        let fullResponse = '';
        const tools = opts.tools ? getOllamaTools() : undefined;

        for await (const chunk of ollama.chatStream({
          model: opts.model,
          messages,
          tools,
        })) {
          const text = chunk.message?.content || '';
          process.stdout.write(text);
          fullResponse += text;
        }

        process.stdout.write('\n');
        sessions.addMessage(session.id, 'assistant', fullResponse, opts.model);
      } catch (err) {
        spinner.stop();
        console.error(chalk.red(`\n❌ Error: ${(err as Error).message}`));
        console.error(chalk.dim('Make sure Ollama is running: ollama serve'));
        process.exit(1);
      }
    },
  );

// ── REPL command ──────────────────────────────────────────
program
  .command('repl')
  .description('Start interactive chat (REPL mode)')
  .option('-m, --model <model>', 'Ollama model to use', config.ollama.model)
  .option('-p, --persona <persona>', 'Persona mode', config.defaultPersona)
  .option('-s, --session <id>', 'Resume a session by ID')
  .option('--tools', 'Enable function calling / tool use', false)
  .option('--rag', 'Enable RAG (search documents)', false)
  .action(
    async (opts: {
      model: string;
      persona: string;
      session?: string;
      tools: boolean;
      rag: boolean;
    }) => {
      console.log(LOGO);

      const health = await ollama.healthCheck();
      if (!health) {
        console.error(
          chalk.red(
            '❌ Cannot connect to Ollama. Make sure it is running: ollama serve',
          ),
        );
        process.exit(1);
      }

      let persona = getPersona(opts.persona);
      let currentModel = opts.model;
      let session = opts.session
        ? sessions.getSession(opts.session)
        : sessions.createSession(opts.persona, currentModel);

      if (!session) {
        session = sessions.createSession(opts.persona, currentModel);
      }

      console.log(chalk.dim(`  Model: ${currentModel}`));
      console.log(chalk.dim(`  Persona: ${persona.emoji} ${persona.name}`));
      console.log(chalk.dim(`  Session: ${session.id.substring(0, 8)}...`));
      console.log(
        chalk.dim(
          '  Commands: /help /mode /models /sessions /tools /clear /quit\n',
        ),
      );

      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      const promptText = () => chalk.hex('#8B5CF6')('▸ ');

      const askQuestion = (): void => {
        rl.question(promptText(), async (input) => {
          const trimmed = input.trim();
          if (!trimmed) {
            askQuestion();
            return;
          }

          // Handle commands
          if (trimmed.startsWith('/')) {
            await handleCommand(trimmed, rl);
            askQuestion();
            return;
          }

          // Send chat message
          sessions.addMessage(session!.id, 'user', trimmed);
          const ollamaMessages = sessions.getOllamaMessages(
            session!.id,
            persona.id,
          );

          // RAG
          if (opts.rag) {
            const rag = new RAGEngine(config.db.path, config.ollama.host);
            const chunks = await rag.search(trimmed);
            if (chunks.length > 0) {
              const ctx = rag.buildRAGContext(chunks);
              ollamaMessages[0].content += ctx;
            }
          }

          process.stdout.write(
            chalk.hex(persona.color)(`\n${persona.emoji} ${persona.name}: `),
          );

          try {
            let fullResponse = '';
            const tools = opts.tools ? getOllamaTools() : undefined;

            for await (const chunk of ollama.chatStream({
              model: currentModel,
              messages: ollamaMessages,
              tools,
            })) {
              const text = chunk.message?.content || '';
              process.stdout.write(text);
              fullResponse += text;
            }

            process.stdout.write('\n\n');
            sessions.addMessage(
              session!.id,
              'assistant',
              fullResponse,
              currentModel,
            );
          } catch (err) {
            console.error(chalk.red(`\n❌ ${(err as Error).message}\n`));
          }

          askQuestion();
        });
      };

      const handleCommand = async (
        cmd: string,
        _rl: ReturnType<typeof createInterface>,
      ) => {
        const parts = cmd.split(' ');
        const command = parts[0].toLowerCase();

        switch (command) {
          case '/help':
            console.log(chalk.hex('#8B5CF6').bold('\n  📖 Commands:'));
            console.log(
              chalk.dim(
                '  /mode <persona>  — Switch persona (default, heretic, savage, genius, chaos, sensei)',
              ),
            );
            console.log(
              chalk.dim('  /models          — List available Ollama models'),
            );
            console.log(chalk.dim('  /model <name>    — Switch model'));
            console.log(chalk.dim('  /sessions        — List saved sessions'));
            console.log(chalk.dim('  /tools           — List available tools'));
            console.log(
              chalk.dim('  /clear           — Clear current session messages'),
            );
            console.log(chalk.dim('  /quit            — Exit REPL\n'));
            break;

          case '/mode':
            if (parts[1]) {
              persona = getPersona(parts[1]);
              sessions.updateSessionPersona(session!.id, persona.id);
              console.log(
                chalk.green(
                  `\n  ✅ Switched to ${persona.emoji} ${persona.name}\n`,
                ),
              );
            } else {
              console.log(
                chalk.hex('#8B5CF6').bold('\n  🎭 Available Personas:'),
              );
              listPersonas().forEach((p) => {
                const active =
                  p.id === persona.id ? chalk.green(' ◀ active') : '';
                console.log(
                  `  ${p.emoji} ${chalk.bold(p.id)} — ${chalk.dim(p.description)}${active}`,
                );
              });
              console.log('');
            }
            break;

          case '/models':
            try {
              const models = await ollama.listModels();
              console.log(
                chalk.hex('#8B5CF6').bold('\n  🤖 Available Models:'),
              );
              models.forEach((m) => {
                const active =
                  m.name === currentModel ? chalk.green(' ◀ active') : '';
                const size = (m.size / 1e9).toFixed(1) + ' GB';
                console.log(
                  `  ${chalk.bold(m.name)} ${chalk.dim(`(${size})`)}${active}`,
                );
              });
              console.log('');
            } catch {
              console.error(chalk.red('\n  ❌ Failed to list models\n'));
            }
            break;

          case '/model':
            if (parts[1]) {
              currentModel = parts[1];
              console.log(
                chalk.green(`\n  ✅ Switched to model: ${currentModel}\n`),
              );
            }
            break;

          case '/sessions':
            const allSessions = sessions.listSessions(10);
            console.log(chalk.hex('#8B5CF6').bold('\n  💬 Recent Sessions:'));
            allSessions.forEach((s) => {
              const active =
                s.id === session!.id ? chalk.green(' ◀ active') : '';
              console.log(
                `  ${chalk.dim(s.id.substring(0, 8))} ${chalk.bold(s.title)} ${chalk.dim(s.updated_at)}${active}`,
              );
            });
            console.log('');
            break;

          case '/tools':
            console.log(chalk.hex('#8B5CF6').bold('\n  🔧 Available Tools:'));
            listTools().forEach((t) => {
              console.log(
                `  ${chalk.bold(t.name)} — ${chalk.dim(t.description)}`,
              );
            });
            console.log(
              chalk.dim(
                `\n  Tools are ${opts.tools ? chalk.green('enabled') : chalk.red('disabled')}. Use --tools flag to enable.\n`,
              ),
            );
            break;

          case '/clear':
            sessions.clearMessages(session!.id);
            console.log(chalk.green('\n  ✅ Messages cleared\n'));
            break;

          case '/quit':
          case '/exit':
            console.log(chalk.dim('\n  👋 Goodbye!\n'));
            closeDb();
            process.exit(0);

          default:
            console.log(
              chalk.yellow(
                `\n  Unknown command: ${command}. Type /help for available commands.\n`,
              ),
            );
        }
      };

      askQuestion();
    },
  );

// ── Models command ────────────────────────────────────────
program
  .command('models')
  .description('List available Ollama models')
  .action(async () => {
    const spinner = ora('Fetching models...').start();
    try {
      const models = await ollama.listModels();
      spinner.stop();
      console.log(chalk.hex('#8B5CF6').bold('\n🤖 Available Ollama Models:\n'));
      if (models.length === 0) {
        console.log(
          chalk.yellow(
            '  No models found. Pull a model first: ollama pull dolphin3',
          ),
        );
      }
      models.forEach((m) => {
        const size = (m.size / 1e9).toFixed(1) + ' GB';
        const family = m.details?.family || 'unknown';
        const params = m.details?.parameter_size || '';
        console.log(
          `  ${chalk.bold(m.name)} ${chalk.dim(`${size} · ${family} · ${params}`)}`,
        );
      });
      console.log('');
    } catch (err) {
      spinner.stop();
      console.error(chalk.red(`❌ ${(err as Error).message}`));
      console.error(chalk.dim('Make sure Ollama is running: ollama serve'));
    }
  });

// ── Sessions command ──────────────────────────────────────
program
  .command('sessions')
  .description('List chat sessions')
  .option('-d, --delete <id>', 'Delete a session')
  .action(async (opts: { delete?: string }) => {
    if (opts.delete) {
      sessions.deleteSession(opts.delete);
      console.log(
        chalk.green(`✅ Session ${opts.delete.substring(0, 8)}... deleted`),
      );
      return;
    }
    const all = sessions.listSessions();
    console.log(chalk.hex('#8B5CF6').bold('\n💬 Chat Sessions:\n'));
    if (all.length === 0) {
      console.log(
        chalk.dim('  No sessions found. Start chatting to create one.'),
      );
    }
    all.forEach((s) => {
      const persona = getPersona(s.persona);
      console.log(
        `  ${chalk.dim(s.id.substring(0, 8))} ${persona.emoji} ${chalk.bold(s.title)} ${chalk.dim(`· ${s.model} · ${s.updated_at}`)}`,
      );
    });
    console.log('');
  });

// ── Ingest command ────────────────────────────────────────
program
  .command('ingest')
  .description('Ingest a document for RAG')
  .argument('<file>', 'File path to ingest')
  .action(async (file: string) => {
    const spinner = ora('Ingesting document...').start();
    try {
      const rag = new RAGEngine(config.db.path, config.ollama.host);
      const doc = await rag.ingestFile(file);
      spinner.succeed(`Ingested "${doc.filename}" — ${doc.chunk_count} chunks`);
    } catch (err) {
      spinner.fail(`Failed: ${(err as Error).message}`);
    }
  });

// ── Personas command ──────────────────────────────────────
program
  .command('personas')
  .description('List available personas')
  .action(() => {
    console.log(chalk.hex('#8B5CF6').bold('\n🎭 Available Personas:\n'));
    listPersonas().forEach((p) => {
      console.log(
        `  ${p.emoji} ${chalk.hex(p.color).bold(p.name)} ${chalk.dim(`(${p.id})`)}`,
      );
      console.log(`    ${chalk.dim(p.description)}\n`);
    });
  });

// Handle stdin pipe
if (!process.stdin.isTTY && process.argv.length <= 2) {
  let input = '';
  process.stdin.setEncoding('utf-8');
  process.stdin.on('data', (chunk) => {
    input += chunk;
  });
  process.stdin.on('end', async () => {
    if (input.trim()) {
      const persona = getPersona(config.defaultPersona);
      process.stdout.write(
        chalk.hex(persona.color)(`${persona.emoji} ${persona.name}: `),
      );
      try {
        for await (const chunk of ollama.chatStream({
          model: config.ollama.model,
          messages: [
            { role: 'system', content: persona.systemPrompt },
            { role: 'user', content: input.trim() },
          ],
        })) {
          process.stdout.write(chunk.message?.content || '');
        }
        process.stdout.write('\n');
      } catch (err) {
        console.error(chalk.red(`\n❌ ${(err as Error).message}`));
      }
    }
  });
} else {
  program.parse();
}
