// The Engineering dialog drivers the suites share. open() closes whatever
// dialog is still showing first, so a stale one never swallows the click,
// and submit() dispatches an input event per field, as the form's draft
// tracking listens for them, before requesting the submit.
export function engineeringDialog(js) {
  const open = (tab) => js(`document.querySelectorAll('dialog[open]').forEach(d=>d.close());document.getElementById('btn-engineering').click();(document.querySelector('[data-tab="${tab}"]')||(document.querySelector('.eng-advanced').click(),document.querySelector('[data-tab="${tab}"]'))).click();true`);
  const submit = (values, selector = '#engineering-body form') => js(`(()=>{const f=document.querySelector(${JSON.stringify(selector)});for(const [k,v] of Object.entries(${JSON.stringify(values)})){const el=f.elements.namedItem(k);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));}f.requestSubmit();return true;})()`);
  return { open, submit };
}
