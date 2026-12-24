// Designs.tsx - the "Save or share" box.

import { useRef, useState } from 'react';
import { designToText, loadSaved, storeSaved, textToDesign, type DesignState, type SavedDesign } from '../model/designLink';
import { getTemplate } from '../model/templates';

interface DesignsProps {
  design: DesignState;
  onOpen: (d: DesignState) => void;
}

export function Designs({ design, onOpen }: DesignsProps) {
  const box = useRef<HTMLDialogElement>(null);
  const linkField = useRef<HTMLInputElement>(null);
  const [saved, setSaved] = useState<SavedDesign[]>(loadSaved);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null); // asks "are you sure?" about this one

  const template = getTemplate(design.templateId);
  const suggestion = `${template.name.replace(/ \(.*\)/, '')}, ${design.frequencyMHz} MHz`;
  const text = designToText(design);
  const badRange = design.sweepTo <= design.sweepFrom; // textToDesign() turns these down
  const link = `${location.origin}${location.pathname}#${text}`;

  const open = () => {
    setSaved(loadSaved()); // another tab may have changed the list
    setMessage('');
    setDeleting(null);
    setName('');
    box.current?.showModal();
  };

  const keep = (list: SavedDesign[], done: string) => {
    if (storeSaved(list)) {
      setSaved(list);
      setMessage(done);
    } else {
      setMessage('Your browser would not save it. Private windows often refuse. The link above works anywhere.');
    }
  };

  const save = () => {
    const title = (name.trim() || suggestion).slice(0, 60);
    const replaced = saved.some(d => d.name === title);
    keep([{ name: title, text }, ...saved.filter(d => d.name !== title)], replaced ? `Replaced "${title}".` : `Saved "${title}".`);
    setName('');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setMessage('Link copied. Paste it anywhere.');
    } catch {
      linkField.current?.select(); // some browsers forbid copying; highlight it instead
      setMessage('Press Ctrl+C to copy the highlighted link.');
    }
  };

  return (
    <>
      <button className="btn" onClick={open}>Save or share</button>
      <dialog ref={box} aria-label="Save or share" className="dialog max-w-lg">
        <div className="space-y-4">
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Share this design</h2>
            <p>The link holds the whole antenna. Anyone who opens it sees exactly what you see{badRange ? ', except for the SWR range' : ''}.</p>
            {badRange && <p className="rounded-md bg-warn-back p-3 text-warn">Your SWR sweep stops at {design.sweepTo} MHz but starts at {design.sweepFrom}, so it can't be kept. The link, and anything you save here, will use 3% either side of {design.frequencyMHz} MHz instead. To keep your own range, fix it in the SWR tab first.</p>}
            <div className="flex gap-2">
              <input ref={linkField} readOnly aria-label="Link to this design" value={link} onFocus={e => e.target.select()} className="field min-w-0 flex-1" />
              <button className="btn btn-primary shrink-0" onClick={copy}>Copy link</button>
            </div>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Saved designs</h2>
            {/* A <form> lets the Enter key press the Save button. */}
            <form className="flex gap-2" onSubmit={e => { e.preventDefault(); save(); }}>
              <input aria-label="Name for this design" placeholder={suggestion} value={name} maxLength={60} onChange={e => setName(e.target.value)} className="field min-w-0 flex-1" />
              <button type="submit" className="btn shrink-0">Save</button>
            </form>
            {saved.length === 0 && <p className="text-mute">Nothing saved yet.</p>}
            <ul className="max-h-60 divide-y divide-line overflow-y-auto">
              {saved.map(d => (
                <li key={d.name} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="min-w-0 truncate text-ink" title={d.name}>{d.name}</span>
                  <span className="flex shrink-0 gap-4">
                    {deleting === d.name ? (
                      <>
                        <button className="text-bad underline" onClick={() => { keep(saved.filter(x => x !== d), `Deleted "${d.name}".`); setDeleting(null); }}>Really delete</button>
                        <button className="text-ink underline" onClick={() => setDeleting(null)}>Keep</button>
                      </>
                    ) : (
                      <>
                        <button
                          className="link"
                          onClick={() => {
                            const found = textToDesign(d.text);
                            if (found) onOpen(found);
                            box.current?.close();
                          }}
                        >Open</button>
                        <button className="text-mute underline" onClick={() => setDeleting(d.name)}>Delete</button>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-mute">These stay in this browser, on this computer. Clearing your browsing data erases them, so keep the link for anything important.</p>
          </section>
          <p role="status" className="min-h-4 text-good">{message}</p>
          <button className="btn w-full" onClick={() => box.current?.close()}>Close</button>
        </div>
      </dialog>
    </>
  );
}
