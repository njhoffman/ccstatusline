import type { ForegroundColorName } from 'chalk';
import {
    Box,
    Text,
    useInput,
    type BoxProps
} from 'ink';
import {
    useEffect,
    useMemo,
    useRef,
    useState,
    type PropsWithChildren
} from 'react';

import { withVimArrows } from '../../utils/input-guards';

export interface ListEntry<V = string | number> {
    label: string;
    sublabel?: string;
    disabled?: boolean;
    description?: string;
    value: V;
    props?: BoxProps;
}

interface ListProps<V = string | number> extends BoxProps {
    items: (ListEntry<V> | '-')[];
    onSelect: (value: V | 'back', index: number) => void;
    onSelectionChange?: (value: V | 'back', index: number) => void;
    initialSelection?: number;
    showBackButton?: boolean;
    color?: ForegroundColorName;
    wrapNavigation?: boolean;
    // When only the number of items changes, keeps the highlight on the item
    // it was on instead of moving it to initialSelection. For a list whose
    // initialSelection doesn't move with the highlighted item.
    keepHighlightOnItemsChange?: boolean;
}

export function List<V = string | number>({
    items,
    onSelect,
    onSelectionChange,
    initialSelection = 0,
    showBackButton,
    color,
    wrapNavigation = true,
    keepHighlightOnItemsChange = false,
    ...boxProps
}: ListProps<V>) {
    const [selectedIndex, setSelectedIndex] = useState(initialSelection);
    const latestOnSelectionChangeRef = useRef(onSelectionChange);
    // Positions reported to the parent that it hasn't passed back yet. Parents
    // echo them through initialSelection a render later, by which time another
    // keypress may have moved on, so an echo must not pull the cursor back.
    const pendingEchoesRef = useRef<number[]>([]);
    const lastInitialSelectionRef = useRef(initialSelection);
    // What the highlight was last fitted to. A new initialSelection moves it
    // there, and so does a new number of items unless keepHighlightOnItemsChange
    // is set: then it stays on the item it was on, or on the same row if that
    // item is gone.
    const fittedToRef = useRef<{ initialSelection: number; items: ListEntry<V>[] } | null>(null);

    const _items = useMemo(() => {
        if (showBackButton) {
            return [...items, '-' as const, { label: '← Back', value: 'back' as V }];
        }
        return items;
    }, [items, showBackButton]);

    const selectableItems = useMemo(
        () => _items.filter(item => item !== '-' && !item.disabled) as ListEntry<V>[],
        [_items]
    );
    const selectedItem = selectableItems[selectedIndex];
    const selectedValue = selectedItem?.value;
    const actualIndex = _items.findIndex(item => item === selectedItem);

    useEffect(() => {
        latestOnSelectionChangeRef.current = onSelectionChange;
    }, [onSelectionChange]);

    useEffect(() => {
        const fittedTo = fittedToRef.current;
        fittedToRef.current = { initialSelection, items: selectableItems };
        const maxIndex = Math.max(selectableItems.length - 1, 0);
        const pendingEchoes = pendingEchoesRef.current;
        const initialSelectionChanged = initialSelection !== lastInitialSelectionRef.current;
        lastInitialSelectionRef.current = initialSelection;

        if (fittedTo !== null && !initialSelectionChanged && fittedTo.items.length === selectableItems.length) {
            return;
        }

        const echoIndex = initialSelectionChanged ? pendingEchoes.indexOf(initialSelection) : -1;
        if (echoIndex !== -1) {
            pendingEchoes.splice(0, echoIndex + 1);
        }

        if (echoIndex !== -1 || (!initialSelectionChanged && pendingEchoes.length > 0)) {
            setSelectedIndex(current => Math.min(current, maxIndex));
            return;
        }

        pendingEchoes.length = 0;
        if (fittedTo === null || initialSelectionChanged || !keepHighlightOnItemsChange) {
            setSelectedIndex(Math.min(initialSelection, maxIndex));
            return;
        }

        setSelectedIndex((index) => {
            const highlightedValue = fittedTo.items[index]?.value;
            const keptIndex = selectableItems.findIndex(item => item.value === highlightedValue);
            return keptIndex === -1 ? Math.min(index, maxIndex) : keptIndex;
        });
    }, [initialSelection, selectableItems, keepHighlightOnItemsChange]);

    useEffect(() => {
        if (selectedValue !== undefined) {
            const onChange = latestOnSelectionChangeRef.current;
            if (onChange && selectedIndex !== (pendingEchoesRef.current.at(-1) ?? lastInitialSelectionRef.current)) {
                pendingEchoesRef.current.push(selectedIndex);
            }
            onChange?.(selectedValue, selectedIndex);
        }
    }, [selectedIndex, selectedValue]);

    useInput((input, rawKey) => {
        const key = withVimArrows(input, rawKey, 'vertical');
        if (key.upArrow) {
            setSelectedIndex((current) => {
                const prev = current - 1;
                if (prev >= 0) {
                    return prev;
                }
                return wrapNavigation ? selectableItems.length - 1 : 0;
            });
            return;
        }

        if (key.downArrow) {
            setSelectedIndex((current) => {
                const next = current + 1;
                if (next <= selectableItems.length - 1) {
                    return next;
                }
                return wrapNavigation ? 0 : selectableItems.length - 1;
            });
            return;
        }

        if (key.return && selectedItem) {
            onSelect(selectedItem.value, selectedIndex);
            return;
        }
    });

    return (
        <Box flexDirection='column' {...boxProps}>
            {_items.map((item, index) => {
                if (item === '-') {
                    return <ListSeparator key={index} />;
                }

                const isSelected = index === actualIndex;

                return (
                    <ListItem
                        key={index}
                        isSelected={isSelected}
                        color={color}
                        disabled={item.disabled}
                        {...item.props}
                    >
                        <Text>
                            <Text>
                                {item.label}
                            </Text>
                            {item.sublabel && (
                                <Text dimColor={!isSelected}>
                                    {' '}
                                    {item.sublabel}
                                </Text>
                            )}
                        </Text>
                    </ListItem>
                );
            })}

            {selectedItem?.description && (
                <Box marginTop={1} paddingLeft={2}>
                    <Text dimColor wrap='wrap'>
                        {selectedItem.description}
                    </Text>
                </Box>
            )}
        </Box>
    );
}

interface ListItemProps extends PropsWithChildren, BoxProps {
    isSelected: boolean;
    color?: ForegroundColorName;
    disabled?: boolean;
}

export function ListItem({
    children,
    isSelected,
    color = 'green',
    disabled,
    ...boxProps
}: ListItemProps) {
    return (
        <Box {...boxProps}>
            <Text color={isSelected ? color : undefined} dimColor={disabled}>
                <Text>{isSelected ? '▶  ' : '   '}</Text>
                <Text>{children}</Text>
            </Text>
        </Box>
    );
}

export function ListSeparator() {
    return <Text> </Text>;
}
