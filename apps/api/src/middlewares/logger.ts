import { pinoLogger } from "hono-pino";

import { env } from "~/config/env.config";

export type { PinoLogger as Logger } from "hono-pino";

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function logger() {
	return pinoLogger({
		pino: {
			level: env.API_LOG_LEVEL,
			/** Request headers are logged, and must not leak credentials. */
			redact: [
				"req.headers.authorization",
				"req.headers.cookie",
				'req.headers["x-api-access-token"]',
			],
		},
	});
}
