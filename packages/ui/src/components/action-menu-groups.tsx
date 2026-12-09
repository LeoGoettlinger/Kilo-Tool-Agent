import {
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
} from "@kilo-desktop/ui/components/dropdown-menu";

export interface ActionMenuChoice {
	readonly id: string;
	readonly title: string;
}

export interface ActionMenuItem {
	readonly key: string;
	/** Names the item's `data-qa-id` (`<qaPrefix>-<id>`). */
	readonly id: string;
	readonly title: string;
	/** Makes the item a submenu of these choices. */
	readonly choices?: readonly ActionMenuChoice[];
	readonly destructive?: boolean;
	run(choiceId?: string): void | Promise<void>;
}

/**
 * Runs an item at once, inside the click (before the menu closes), swallowing
 * its failure: items report their own.
 */
function runItem(item: ActionMenuItem, choiceId?: string): void {
	try {
		void Promise.resolve(item.run(choiceId)).catch(() => undefined);
	} catch {
		// Reported by the item.
	}
}

/**
 * Groups of actions inside a dropdown or context menu, a separator between
 * groups — and before the first when `separated` (other items come first).
 * An item with choices is a submenu.
 */
export function ActionMenuGroups({
	groups,
	qaPrefix,
	separated = false,
	subContentProps,
}: {
	readonly groups: readonly (readonly ActionMenuItem[])[];
	readonly qaPrefix: string;
	readonly separated?: boolean;
	/** Data attributes for each submenu's popup (it portals apart from the menu's own). */
	readonly subContentProps?: Readonly<Record<`data-${string}`, string>>;
}) {
	return groups.map((group, index) => (
		<ActionMenuGroup
			key={group.map((item) => item.key).join("|")}
			group={group}
			qaPrefix={qaPrefix}
			separated={separated || index > 0}
			subContentProps={subContentProps}
		/>
	));
}

function ActionMenuGroup({
	group,
	qaPrefix,
	separated,
	subContentProps,
}: {
	readonly group: readonly ActionMenuItem[];
	readonly qaPrefix: string;
	readonly separated: boolean;
	readonly subContentProps: Readonly<Record<`data-${string}`, string>> | undefined;
}) {
	return (
		<>
			{separated ? <DropdownMenuSeparator /> : null}
			<DropdownMenuGroup>
				{group.map((item) =>
					item.choices ? (
						<DropdownMenuSub key={item.key}>
							<DropdownMenuSubTrigger data-qa-id={`${qaPrefix}-${item.id}`}>
								{item.title}
							</DropdownMenuSubTrigger>
							<DropdownMenuSubContent {...subContentProps}>
								<DropdownMenuGroup>
									{item.choices.map((choice) => (
										<DropdownMenuItem
											key={choice.id}
											data-qa-id={`${qaPrefix}-${item.id}-${choice.id}`}
											onClick={() => runItem(item, choice.id)}
										>
											{choice.title}
										</DropdownMenuItem>
									))}
								</DropdownMenuGroup>
							</DropdownMenuSubContent>
						</DropdownMenuSub>
					) : (
						<DropdownMenuItem
							key={item.key}
							data-qa-id={`${qaPrefix}-${item.id}`}
							variant={item.destructive ? "destructive" : "default"}
							onClick={() => runItem(item)}
						>
							{item.title}
						</DropdownMenuItem>
					),
				)}
			</DropdownMenuGroup>
		</>
	);
}
