import { UsersRound, ArrowUpRight } from 'lucide-react';
import * as React from 'react';

export function SiteHeader(): React.ReactElement {
  return (
    <header className="site-bar">
      <nav aria-label="Main">
        <a className="site-home" href="/" aria-label="INFLIX home">
          <img src="/wordmark-symbol.svg" alt="" width="32" height="24" />
          <span>INFLIX</span>
        </a>
        <a className="site-room" href="/join">
          <UsersRound size={15} aria-hidden="true" /> Join room
        </a>
        <a className="site-room" href="/create">
          Create a room <ArrowUpRight size={15} strokeWidth={2.2} aria-hidden="true" />
        </a>
        <a className="site-account" href="/">Home</a>
      </nav>
    </header>
  );
}
