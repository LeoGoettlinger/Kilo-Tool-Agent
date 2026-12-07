import { SoloAwareExpandableRow, SoloAwareLabelRow } from "./tool-ui-activity-row";
import { getToolFilePath } from "./tool-ui-file-mutation";
import { basename, resultText, ToolOutputText, truncate } from "./tool-ui-shared";
import type { ToolCallComponent } from "./tool-call";

export const ReadActivity: ToolCallComponent = ({ args, status, toolCallId }) => {
	const path = getToolFilePath(args as Record<string, unknown> | undefined);
	const fileName = path ? basename(path) : undefined;

	return (
		<SoloAwareLabelRow
			kind="reading"
			liveVerb="Reading"
			doneVerb="Read"
			object={fileName}
			status={status}
			toolCallId={toolCallId}
		/>
	);
};
ReadActivity.displayName = "ReadActivity";

export const GrepActivity: ToolCallComponent = ({ args, result, status, toolCallId }) => {
	const record = args as Record<string, unknown> | undefined;
	const pattern =
		typeof record?.pattern === "string"
			? record.pattern
			: typeof record?.query === "string"
				? record.query
				: undefined;
	const output = resultText(result);
	const hasDetail = output.length > 0 && status?.type !== "running";

	return (
		<SoloAwareExpandableRow
			kind="searching"
			liveVerb="Searching"
			doneVerb="Searched"
			object={pattern ? truncate(pattern) : undefined}
			status={status}
			disclosureId={toolCallId}
			hasDetail={hasDetail}
			detail={<ToolOutputText text={output} />}
		/>
	);
};
GrepActivity.displayName = "GrepActivity";

export const GlobActivity: ToolCallComponent = ({ args, result, status, toolCallId }) => {
	const record = args as Record<string, unknown> | undefined;
	const pattern =
		typeof record?.pattern === "string"
			? record.pattern
			: typeof record?.glob === "string"
				? record.glob
				: undefined;
	const output = resultText(result);
	const hasDetail = output.length > 0 && status?.type !== "running";

	return (
		<SoloAwareExpandableRow
			kind="searching"
			liveVerb="Finding"
			doneVerb="Found"
			object={pattern ? truncate(pattern) : undefined}
			status={status}
			disclosureId={toolCallId}
			hasDetail={hasDetail}
			detail={<ToolOutputText text={output} />}
		/>
	);
};
GlobActivity.displayName = "GlobActivity";
