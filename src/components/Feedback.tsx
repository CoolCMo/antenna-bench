// Feedback.tsx - "Contact & feedback", in a way that works for everybody.
//
// WHY A BOX? The usual email link (it starts with "mailto:") only asks the computer to open
// its email program. Plenty of people read their mail in a browser and have never set one
// up, so for them the link does nothing at all, and doesn't say why. This box offers three
// ways instead: copy the address, open Gmail, or open the email program.
//
// Nothing is sent from here. Whatever they choose, they see the message before it goes.

import { useRef, useState } from 'react';

// Put together here, not written out, so the simpler programs that collect addresses for
// spam don't find it.
const ADDRESS = ['info', 'qdflabs.com'].join('@');

interface Props {
  subject: string; // says which tool and version it's about
  /** What would help us see what they saw, worked out when the box opens. Null if there's nothing yet. */
  details: () => string | null;
  /** The words beside the check box, such as "Include a link to my design". */
  detailsLabel: string;
  className?: string;
}

export function Feedback({ subject, details, detailsLabel, className }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  const [extra, setExtra] = useState<string | null>(null);
  const [include, setInclude] = useState(true);
  const [copied, setCopied] = useState<'address' | 'extra' | 'failed' | null>(null);

  const open = () => {
    setExtra(details());
    setCopied(null);
    box.current?.showModal();
  };
  const copy = async (what: 'address' | 'extra', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied('failed'); // some browsers and settings don't let a page copy
    }
  };

  // encodeURIComponent makes text safe to put in a web address: spaces, line breaks and all.
  const body = include && extra ? `\n\n\n---\n${extra}` : '';
  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(ADDRESS)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const program = `mailto:${ADDRESS}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <>
      <button type="button" className={className} onClick={open}>Contact & feedback</button>
      <dialog ref={box} aria-label="Contact & feedback" className="dialog max-w-md text-base">
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">Contact & feedback</h2>
          <p>Got a question? Found something wrong, confusing, or missing? Write to:</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <b className="select-all break-all">{ADDRESS}</b>
            <button type="button" className="btn" onClick={() => copy('address', ADDRESS)}>{copied === 'address' ? 'Copied' : 'Copy address'}</button>
          </div>
          {extra && (
            <div className="space-y-2 rounded-md border border-line p-3">
              <label className="flex items-center gap-2 font-semibold"><input type="checkbox" className="size-4 accent-accent" checked={include} onChange={e => setInclude(e.target.checked)} /> {detailsLabel}</label>
              {include && (
                <>
                  <p className="max-h-44 overflow-y-auto text-sm break-words whitespace-pre-wrap text-mute">{extra}</p>
                  <button type="button" className="link min-h-8 text-sm" onClick={() => copy('extra', extra)}>{copied === 'extra' ? 'Copied' : 'Copy this part'}</button>
                </>
              )}
            </div>
          )}
          {copied === 'failed' && <p role="alert" className="text-bad">Your browser won't let the page copy. Select the text and copy it yourself.</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            <a className="btn btn-primary" href={gmail} target="_blank" rel="noreferrer">Write in Gmail</a>
            <a className="btn" href={program}>My email program</a>
          </div>
          <p className="text-sm text-mute">Nothing is sent until you press Send in your own email.</p>
          <button type="button" className="btn w-full" onClick={() => box.current?.close()}>Close</button>
        </div>
      </dialog>
    </>
  );
}
