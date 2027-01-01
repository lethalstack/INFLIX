import { sections } from './world/sections';

export function ConnectIcons() {
  return (
    <span className="shortcut-cycle" aria-hidden="true">
      {sections.map(({ name, icon: Icon }) => <i key={name}><Icon /></i>)}
    </span>
  );
}
