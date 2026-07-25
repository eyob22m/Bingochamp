import { AlertTriangle } from "lucide-react";
import { MESSAGING_FEATURES, type MessagingFeatureKey } from "../../../lib/messaging/featureFlags";

export function FeatureFlagBanner({ feature }: { feature: MessagingFeatureKey }) {
  const cfg = MESSAGING_FEATURES[feature];
  if (cfg.backend) return null;

  return (
    <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-fg">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
      <div>
        <p className="font-semibold text-heading">Preview mode — {cfg.label}</p>
        <p className="mt-0.5 text-xs text-muted">{cfg.description} Changes are saved locally in your browser.</p>
      </div>
    </div>
  );
}
