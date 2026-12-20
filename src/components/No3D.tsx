// No3D.tsx - the note that goes above the plain drawing when the browser can't do 3D.
//
// Browsers draw 3D with a feature called WebGL, which uses the computer's graphics
// hardware. It can be missing on old computers, blocked at work, or shut off by the
// browser itself after a few graphics crashes. Only the picture needs it. The math doesn't.

export function No3D({ onRetry, onKeepPlain }: { onRetry: () => void; onKeepPlain: () => void }) {
  return (
    // <details> is the browser's own "click to open" box. Closed, it shows only <summary>.
    <details role="status" className="absolute inset-x-0 top-0 z-20 max-h-full min-h-10 overflow-y-auto border-b border-line bg-panel px-4 text-sm xl:px-6">
      <summary className="cursor-pointer py-2.5 font-medium">Plain drawing: this browser's 3D graphics are off</summary>
      <div className="max-w-lg space-y-2.5 pb-3">
        <p>Everything still works, and your numbers aren't affected. To get 3D back, try these in order:</p>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            Save your design, then restart the whole browser. After a few graphics crashes, it keeps 3D off until you do.
            Closing the window may not be enough. In Chrome, type <b className="select-all">chrome://restart</b> in the address bar. In Edge, it's <b className="select-all">edge://restart</b>.
          </li>
          <li>Search the browser's settings for "acceleration" and turn it on.</li>
          <li>Update the computer's graphics driver, then the browser.</li>
          <li>Try a different browser. If you're using Remote Desktop, try it at the computer itself.</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={onRetry}>Try 3D again</button>
          <button className="btn" onClick={onKeepPlain}>Always use the plain drawing</button>
        </div>
      </div>
    </details>
  );
}
