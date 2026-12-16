// ErrorBoundary.tsx - keeps one broken part from blanking the whole page.
//
// When a React component crashes, React removes everything around it, up to the
// nearest "error boundary". The old project had none, so one mistake in the 3D view
// erased the entire page. React only allows boundaries to be written as a class, an
// older style of component, which is why this file looks different from the others.

import { Component, type ReactNode } from 'react';

interface Props {
  name: string;
  children: ReactNode; // whatever is placed between the opening and closing tags
}

export class ErrorBoundary extends Component<Props, { message: string | null }> {
  state = { message: null };

  // React calls this when something inside crashes. What it returns becomes the new state.
  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.message === null) return this.props.children;
    return (
      <div role="alert" className="m-4 rounded border border-rose-700 bg-rose-950 p-3 text-xs text-rose-200">
        <p className="mb-1 font-semibold">{this.props.name} stopped working.</p>
        <p className="mono mb-2">{this.state.message}</p>
        <button className="btn" onClick={() => this.setState({ message: null })}>Try again</button>
      </div>
    );
  }
}
