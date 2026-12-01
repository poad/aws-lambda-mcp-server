import { Logger } from '@aws-lambda-powertools/logger';
import { handle } from '@hono/aws-lambda';
import { McpServer } from '@modelcontextprotocol/server';
import { createHonoApp } from 'aws-lambda-mcp-server';
import { z } from 'zod';

const logger = new Logger();

const createMcpServer = () => {
  const server = new McpServer({
    name: 'hello-server',
    version: '1.0.0',
  });

  server.registerTool(
    'say_hello',
    {
      description: 'Greets the user with a friendly message.',
      inputSchema: z.object({ who: z.string() }),
    },
    async ({ who }: { who: string }) => ({
      content: [
        {
          type: 'text',
          text: `${who} さん、こんにちは！`,
        },
      ],
    }),
  );
  return server;
};
const app = createHonoApp(createMcpServer, {
  // host: '0.0.0.0' は認証・認可を無効にする（開発用。本番では適切な認証を設定してください）
  host: '0.0.0.0',
});

// Lambda handler
export const handler = handle(app);

// 以下、ローカルサーバー向けコード

if (!process.env.AWS_LAMBDA_FUNCTION_NAME) {
  const main = async () => {
    const { z } = await import('zod');
    // 0 と well-known ポートはこのアプリの仕様として許可しない
    const portSchema = z.coerce.number().int().min(1024).max(65535).default(8080);
    const parsePort = (value: string | undefined): number => {
      const result = portSchema.safeParse(value);
      if (!result.success) {
        logger.warn(
          `無効または要件で許可されていないポート値: ${result.error.issues[0].message} (デフォルト: 8080に設定)`,
        );
        return 8080;
      }
      return result.data;
    };

    const { serve } = await import('@hono/node-server');

    const port = parsePort(process.env.PORT);

    try {
      const server = serve(
        {
          fetch: app.fetch,
          port,
        },
        (info) => {
          logger.info(`MCP サーバーがポート ${info.port} でリッスン中`);
        },
      );
      // Graceful shutdown
      const shutdown = () => {
        logger.info('サーバーをシャットダウンしています...');
        const shutdownTimeout = setTimeout(() => {
          logger.warn('シャットダウンがタイムアウトしました。強制終了します。');
          process.exit(1);
        }, 5000); // 5秒のタイムアウト

        server.close(() => {
          clearTimeout(shutdownTimeout);
          logger.info('サーバーが正常にシャットダウンされました');
          process.exit(0);
        });
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    } catch (error) {
      logger.error('サーバーのセットアップに失敗しました:', {
        error:
          error instanceof Error ? { name: error.name, message: error.message } : String(error),
      });
      process.exit(1);
    }
  };
  main().catch((err) => {
    logger.error('error', {
      error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
    });
    process.exit(1);
  });
}
