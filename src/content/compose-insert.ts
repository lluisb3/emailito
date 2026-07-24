// Shared draft-insertion helper for the mail adapters. Kept in one place so the
// (security-load-bearing) insertion logic can't drift between Gmail and Outlook.
//
// The draft is inserted as DOM text nodes prepended above whatever quoted
// history the mail client already placed in the compose box. It deliberately
// never touches box.innerHTML: reassigning it would serialize and re-parse the
// quoted email (sender-authored, sanitizer-processed HTML), a classic
// mutation-XSS vector, and would also wipe the client's own editor state
// (undo stack, listeners).

// The nodes of the last insertion, per compose box, so clicking Insert again
// (e.g. after a Regenerate) REPLACES the previous draft instead of stacking a
// duplicate above it. Replacement only happens when every previously inserted
// node is still in place and unedited — if the user touched the inserted text,
// it is left alone: silently destroying their edits would be worse than a
// duplicate they can see and delete.
const lastInsert = new WeakMap<HTMLElement, { nodes: ChildNode[]; values: (string | null)[] }>()

/** Prepend `text` (plain, multi-line) into an open contenteditable compose box. */
export function insertDraftInto(box: HTMLElement, text: string): void {
  box.focus()

  const prev = lastInsert.get(box)
  if (prev && prev.nodes.every((n, i) => n.parentNode === box && n.nodeValue === prev.values[i])) {
    prev.nodes.forEach((n) => n.remove())
  }

  // Build a fragment: each line becomes a text node, lines separated by <br>.
  // createTextNode escapes nothing into markup — the draft can never become
  // live DOM, whatever the model (or a prompt-injected sender) put in it.
  const frag = document.createDocumentFragment()
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    if (line) frag.appendChild(document.createTextNode(line))
    if (i < lines.length - 1) frag.appendChild(document.createElement('br'))
  })
  // A blank line between the draft and the quoted history below it.
  frag.appendChild(document.createElement('br'))
  frag.appendChild(document.createElement('br'))

  // Capture the node list before insertBefore empties the fragment; the same
  // node objects move into the box, so the references stay valid.
  const nodes = Array.from(frag.childNodes)
  box.insertBefore(frag, box.firstChild)
  lastInsert.set(box, { nodes, values: nodes.map((n) => n.nodeValue) })
  box.dispatchEvent(new InputEvent('input', { bubbles: true }))
}
