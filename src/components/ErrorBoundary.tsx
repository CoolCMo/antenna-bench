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
  // Optional. Given the error, returns a kinder message for it, or null to use the plain one.
  explain?: (message: string, retry: () => void) => ReactNode;
}

export class ErrorBoundary extends Component<Props, { message: string | null }> {
  state: { message: string | null } = { message: null };

  // React calls this when something inside crashes. What it returns becomes the new state.
  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.message === null) return this.props.children;
    const retry = () => this.setState({ message: null });
    const explained = this.props.explain?.(this.state.message, retry);
    if (explained) return explained;
    return (
      <div role="alert" className="m-4 rounded-md border border-bad bg-bad-back p-3 text-bad">
        <p className="mb-1 font-semibold">{this.props.name} stopped working.</p>
        <p className="mb-2">{this.state.message}</p>
        <button className="btn" onClick={retry}>Try again</button>
      </div>
    );
  }
}
