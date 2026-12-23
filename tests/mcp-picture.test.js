import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../mcp/server.mjs';
import { createSession } from '../mcp/session.mjs';
import { pictureSize, pictureOf } from '../mcp/picture.mjs';

test('an agent gets a picture of the board with the layout findings', async () => {
  let drawn;
  const session = createSession({ files: {}, picture: async (svg, bounds) => { drawn = { svg, bounds }; return Buffer.from('png'); } });
  assert.match((await session.call('view_board', {})).text, /empty/);
  await session.call('apply_edits', { ops: [{ op: 'add_part', ref: 'm', kind: 'mcu' }] });
  const reply = await createHandler(session)({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'view_board', arguments: {} } });
  assert.deepEqual(reply.result.content[0], { type: 'image', data: Buffer.from('png').toString('base64'), mimeType: 'image/png' });
  assert.match(reply.result.content[1].text, /Layout checks/);
  assert.match(drawn.svg, /^<svg/);
  assert.equal(session.tools().find((t) => t.name === 'view_board').annotations.readOnlyHint, true);
  assert.deepEqual(pictureSize({ w: 4000, h: 1000 }), { width: 1568, height: 392 });
  await assert.rejects(pictureOf('<svg/>', { w: 1, h: 1 }, { browser: null }), /CHROME_PATH/);
  await assert.rejects(pictureOf('<svg/>', { w: 1, h: 1 }, { browser: process.execPath }), /did not draw/);
});
