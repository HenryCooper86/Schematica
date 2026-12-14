// The only files the MCP server touches: boards, drawings and netlists inside one
// folder. A path is resolved through symlinks before it is judged, so neither
// `..` nor a link inside the folder reaches anything outside it.
import { constants } from 'node:fs';
import { chmod, link, lstat, open, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { assertBoardSize } from '../src/board-limits.js';

export const BOARD_EXT = '.schematica.json';

export function createBoardFiles(rootPath) {
  const ready = realpath(resolve(rootPath));
  // Whoever uses the folder hears that it is missing. Until then nobody is
  // listening, and Node ends a process over a failure nobody hears.
  ready.catch(() => {});
  const inside = (root, path) => {
    const rel = relative(root, path);
    return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  };
  async function locate(input, ext) {
    const root = await ready;
    if (typeof input !== 'string' || !input.trim() || input.includes('\0')) throw new Error('Pass a file path.');
    const path = resolve(root, input.trim());
    const endings = [ext].flat();
    if (!endings.some((e) => path.toLowerCase().endsWith(e))) throw new Error(`The file name must end in ${endings.join(' or ')}.`);
    let folder;
    try { folder = await realpath(dirname(path)); } catch { throw new Error(`The folder of ${input} does not exist.`); }
    const actual = join(folder, basename(path));
    if (!inside(root, actual)) throw new Error(`${input} is outside the board folder ${root}. Start the server with --root to use another folder.`);
    const info = await lstat(actual).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
    if (info && !info.isFile()) throw new Error(`${input} is not a regular file.`);
    return { path: actual, name: relative(root, actual), exists: !!info, mode: info ? info.mode & 0o777 : undefined };
  }
  // Opened without following a link, so what is read is the file that was
  // judged and not one swapped in behind it.
  async function read(file) {
    const handle = await open(file.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      assertBoardSize((await handle.stat()).size);
      return await handle.readFile('utf8');
    } finally { await handle.close(); }
  }
  return {
    root: () => ready,
    locate,
    async readBoard(input) {
      const file = await locate(input, BOARD_EXT);
      if (!file.exists) throw new Error(`${input} does not exist.`);
      return { ...file, text: await read(file) };
    },
    async readNetlist(input) {
      const file = await locate(input, ['.net', '.xml']);
      if (!file.exists) throw new Error(`${input} does not exist.`);
      return { ...file, text: await read(file) };
    },
    read,
    // Written beside the target and renamed over it, so a reader never sees
    // half a board and a failed write leaves the old one whole. A file that was
    // not there when the path was judged is put in place by a link, which fails
    // if another program has made one since; a rename would replace it.
    async write(file, text) {
      const draft = join(dirname(file.path), `.${basename(file.path)}.${randomUUID()}.tmp`);
      try {
        await writeFile(draft, text, { flag: 'wx', mode: file.mode ?? 0o666 });
        if (file.exists) await chmod(draft, file.mode);
        // The folder may have been swapped for a link since it was judged.
        if (await realpath(dirname(file.path)) !== dirname(file.path)) throw new Error(`The folder of ${file.name} changed while it was being saved.`);
        if (file.exists) await rename(draft, file.path);
        else {
          await link(draft, file.path).catch(async (error) => {
            if (error.code === 'EEXIST') throw new Error(`${file.name} was created by another program just now. Choose another name, or pass overwrite: true to replace it.`);
            // Some file systems have no links; create the file outright there.
            await writeFile(file.path, text, { flag: 'wx' });
          });
          await unlink(draft);
        }
      } catch (error) {
        await unlink(draft).catch(() => {});
        throw error;
      }
    },
  };
}
