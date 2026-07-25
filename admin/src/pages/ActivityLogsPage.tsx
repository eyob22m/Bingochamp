import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

/** Activity logs are consolidated under Administrator Management. */
export function ActivityLogsPage() {
  const navigate = useNavigate();
  useEffect(() => {
    navigate("/admins?tab=activity", { replace: true });
  }, [navigate]);
  return null;
}
