import type { IncomingMessage, ServerResponse } from 'node:http';
import { forwardToFastify } from './_handler';

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  await forwardToFastify(req, res, '/api/dashboard', true);
}
