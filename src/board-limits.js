// The one size limit for anything read whole as a board: a file, a share
// link, a shared review revision, a KiCad netlist, the check-board script.
// Real boards are tens of kilobytes; the cap keeps a hostile input from
// stalling the parser. A leaf module, so the guide page and the importers can
// share the limit without loading the board loader. The message names the
// size, so keep the two together.
import { tr } from './i18n.js';

export const MAX_BOARD_BYTES = 16 * 1024 * 1024;

export function assertBoardSize(bytes) {
  if (bytes > MAX_BOARD_BYTES) throw Object.assign(new Error(tr('Board file exceeds 16 MiB.')), { code: 'too-large' });
}
