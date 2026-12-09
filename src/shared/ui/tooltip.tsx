import './tooltip.css';

export function Tooltip({ label, placement = 'left', align = 'center' }: {
  label: string;
  placement?: 'left' | 'below';
  align?: 'start' | 'center' | 'end';
}) {
  // The trigger supplies its accessible name. This label is its visual equivalent.
  return <span className="ui-tooltip" aria-hidden="true" data-placement={placement} data-align={align}>{label}</span>;
}
