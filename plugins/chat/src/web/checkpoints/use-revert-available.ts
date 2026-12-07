import { useAuiState } from "@assistant-ui/react";
import { useQuery } from "@tanstack/react-query";

import { useChatGlobalClient } from "../runtime/chat-connection";
import { selectOpenCodeExtras } from "../runtime/use-optional-opencode-runtime-extras";

/**
 * Whether this chat can revert (and so edit) its prompts: its folder is a git
 * repository. Kilo checkpoints only git projects and reports any other
 * folder's reverts as `not-a-git-repo`, so like the other Kilo clients the
 * actions are offered on every answered prompt there and nowhere else.
 * False until the project is known, and when asking fails.
 */
export function useRevertAvailable(): boolean {
	const client = useChatGlobalClient();
	const directory = useAuiState(
		(s) => selectOpenCodeExtras(s.thread.extras)?.session?.directory ?? undefined,
	);
	const project = useQuery({
		queryKey: ["kilo.chat", "project.vcs", directory],
		queryFn: async () => {
			if (!client || !directory) return false;
			const { data } = await client.project.current({ directory }, { throwOnError: true });
			return data?.vcs === "git";
		},
		enabled: client !== undefined && directory !== undefined,
		retry: false,
		// Long enough that every action bar in a transcript shares one answer;
		// short enough that a `git init` shows up without reopening the chat.
		staleTime: 30_000,
	});
	return project.data === true;
}
