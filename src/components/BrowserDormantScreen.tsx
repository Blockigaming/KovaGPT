export function BrowserDormantScreen({
  sleeping = false,
  busy = false,
  onWake,
}: {
  sleeping?: boolean;
  busy?: boolean;
  onWake: () => void;
}) {
  return (
    <div className="kova-browser-dormant">
      <div className="kova-browser-dormant-preview" aria-hidden="true">
        <div className="kova-browser-dormant-mark">
          <img src="/kova-logo.png" alt="" />
          <span>Z</span>
          <span>Z</span>
          <span>Z</span>
        </div>
      </div>
      <p>{sleeping ? "Computer is sleeping" : "Computer is idle"}</p>
      {!sleeping && (
        <p className="text-sm text-muted-foreground">No browser session is running yet.</p>
      )}
      <button type="button" className="kova-browser-wake" disabled={busy} onClick={onWake}>
        {busy ? "Waking…" : "Click to wake"}
      </button>
    </div>
  );
}
