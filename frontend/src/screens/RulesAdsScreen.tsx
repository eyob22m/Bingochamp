import { AdsContent } from "../components/AdsContent";
import { AppHeader } from "../components/AppHeader";
import { RulesContent } from "../components/RulesContent";

interface RulesAdsScreenProps {
  onProfileClick?: () => void;
  profileActive?: boolean;
}

/** @deprecated Use Profile → Rules / Ads sections instead. */
export function RulesAdsScreen({ onProfileClick, profileActive }: RulesAdsScreenProps) {
  return (
    <div className="flex min-h-0 flex-col pb-28">
      <AppHeader onProfileClick={onProfileClick} profileActive={profileActive} />
      <div className="flex-1 overflow-y-auto px-4 pt-4">
        <AdsContent />
        <div className="mt-8 border-t border-border-faint pt-8">
          <RulesContent />
        </div>
      </div>
    </div>
  );
}
