import { useEffect, useRef, useState } from "react";
import { checkOrganisationUsernameAvailability } from "../services/organisations";
import { createLatestRequestGate, usernameErrorState, usernameInputState, usernameResponseState } from "../utils/usernameAvailability";

export default function useUsernameAvailability(value, { organisationId = "", currentUsername = "", enabled = true } = {}) {
  const input = usernameInputState(value, { currentUsername, enabled });
  const { username } = input;
  const [result, setResult] = useState({ status: "empty", message: "Enter a username to check availability." });
  const requestGate = useRef(null);
  if (!requestGate.current) requestGate.current = createLatestRequestGate();

  useEffect(() => {
    if (input.status !== "checking") {
      setResult(input);
      return undefined;
    }

    const requestVersion = requestGate.current.begin();
    setResult(input);
    const timer = setTimeout(async () => {
      try {
        const response = await checkOrganisationUsernameAvailability(username, organisationId);
        if (requestGate.current.isLatest(requestVersion)) setResult({ username, ...usernameResponseState(response) });
      } catch {
        if (requestGate.current.isLatest(requestVersion)) setResult({ username, ...usernameErrorState() });
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      requestGate.current.cancel(requestVersion);
    };
  }, [username, input.status, input.message, organisationId]);

  return { ...result, canSubmit: enabled && result.username === username && (result.status === "available" || result.status === "current") };
}
