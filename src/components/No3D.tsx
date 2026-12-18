// No3D.tsx - what people see in place of the 3D view when their browser can't draw it.
//
// Browsers draw 3D with a feature called WebGL, which uses the computer's graphics
// hardware. It can be missing on old computers, blocked at work, or shut off by the
// browser itself after a graphics crash. Only the picture needs it. The math doesn't.

export function No3D({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="absolute inset-0 overflow-y-auto p-4 xl:p-6">
      <div className="max-w-md space-y-3 rounded-md border border-line bg-panel p-4">
        <h2 className="text-lg font-semibold">Your browser can't show the 3D view</h2>
        <p>Its 3D graphics are turned off or not available. Everything else still works, and your numbers aren't affected.</p>
        <p>To get it back, try these in order:</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Wait three minutes, then press Try again. Browsers often switch 3D off for a short while after the graphics restart, and then it comes back by itself.</li>
          <li>Save your design, then close the browser and open it again.</li>
          <li>Search the browser's settings for "acceleration" and turn it on.</li>
          <li>Update the browser, or try a different one.</li>
        </ol>
        <button className="btn" onClick={onRetry}>Try again</button>
      </div>
    </div>
  );
}
