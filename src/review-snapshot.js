import {deserialize} from './serialize.js';
import {assertBoardSize} from './board-limits.js';
import {tr} from './i18n.js';
import {canonical} from './compare.js';
// Same normalized content on both sides of the optional shared-review boundary.
export function reviewSnapshot(input){
 const encoded=JSON.stringify(input);
 assertBoardSize(new TextEncoder().encode(encoded).length);
 const {doc:board,warnings}=deserialize(encoded);
 if(warnings.length)throw Error(tr('Repair the board before publishing a shared revision.'));
 return {board,canonical:JSON.stringify(canonical(board))};
}
export async function reviewHash(input){
 const {canonical:form}=reviewSnapshot(input);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(form));
 return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
