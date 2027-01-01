import { useEffect, useState } from "react";
import {
  Input,
  InputBase,
  Button,
  Combobox,
  Group,
  Text,
  useCombobox,
  Loader,
} from "@mantine/core";
import { MapPin, Search, Check } from "lucide-react";
import { type Place, suggestedCities, samePlace } from "./domain";
import { reviewHeaders } from "./reviewAccess";

export function PlaceInput({
  label,
  value,
  onChange,
  issue,
}: {
  label: string;
  value: Place | null;
  onChange: (v: Place | null) => void;
  issue?: string;
}) {
  const id = label.toLowerCase();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [status, setStatus] = useState("idle");
  const combobox = useCombobox({
    onDropdownOpen: () => combobox.focusSearchInput(),
    onDropdownClose: () => {
      combobox.resetSelectedOption();
      setQuery("");
      combobox.focusTarget();
    },
  });
  useEffect(() => {
    if (query.trim().length < 2) {
      setSuggestions([]);
      setStatus("idle");
      return;
    }
    const controller = new AbortController();
    setSuggestions([]);
    setStatus("pending");
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(
          "/api/places?q=" + encodeURIComponent(query.trim()),
          {
            signal: controller.signal,
            headers: reviewHeaders(),
          },
        );
        if (!r.ok) throw Error("Search unavailable");
        const j = await r.json();
        if (!controller.signal.aborted) {
          setSuggestions(j.places || []);
          setStatus(j.places?.length ? "ready" : "empty");
        }
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  const browsing = query.trim().length < 2;
  const quick = [
    ...(value ? [value] : []),
    ...suggestedCities.filter((p) => !value || !samePlace(p, value)),
  ].slice(0, 5);
  const options = browsing ? quick : status === "ready" ? suggestions : [];
  const hint = value ? "Location selected" : "Select a matching US city.";
  return (
    <div className="place">
      <Combobox
        store={combobox}
        withinPortal
        radius="md"
        shadow="md"
        onOptionSubmit={(index) => {
          const choice = options[Number(index)];
          if (choice) onChange(choice);
          combobox.closeDropdown();
        }}
      >
        <Combobox.Target targetType="button" withExpandedAttribute>
          <InputBase
            component="button"
            type="button"
            label={label}
            description={issue || hint}
            inputWrapperOrder={["label", "input", "description", "error"]}
            classNames={{
              description:
                "field-help " +
                (issue ? "field-error" : value ? "field-valid" : ""),
            }}
            id={id}
            aria-label={label}
            aria-invalid={!!issue}
            error={!!issue}
            leftSection={<MapPin size={16} aria-hidden="true" />}
            rightSection={<Combobox.Chevron />}
            rightSectionPointerEvents="none"
            onClick={() => combobox.toggleDropdown()}
            pointer
          >
            {value?.name || (
              <Input.Placeholder>Select a US city</Input.Placeholder>
            )}
          </InputBase>
        </Combobox.Target>
        <Combobox.Dropdown>
          <Combobox.Search
            value={query}
            aria-label={"Search " + label.toLowerCase() + " cities"}
            placeholder="Search any US city"
            leftSection={<Search size={15} aria-hidden="true" />}
            onChange={(e) => {
              setQuery(e.currentTarget.value);
              setSuggestions([]);
              setStatus(
                e.currentTarget.value.trim().length >= 2 ? "pending" : "idle",
              );
              combobox.resetSelectedOption();
            }}
          />
          <Combobox.Options mah={260} style={{ overflowY: "auto" }}>
            {browsing ? (
              <Combobox.Group label="Suggested cities">
                {options.map((p, i) => (
                  <Combobox.Option
                    value={String(i)}
                    key={p.name}
                    aria-label={p.name}
                    active={!!value && samePlace(p, value)}
                  >
                    <Group gap="xs" wrap="nowrap" justify="space-between">
                      <Group gap={8} wrap="nowrap">
                        <MapPin size={15} color="var(--mantine-color-dimmed)" />
                        <Text size="sm">{p.name.replace(", US", "")}</Text>
                      </Group>
                      {value && samePlace(p, value) && (
                        <Check
                          size={16}
                          color="var(--mantine-primary-color-filled)"
                        />
                      )}
                    </Group>
                  </Combobox.Option>
                ))}
              </Combobox.Group>
            ) : status === "pending" ? (
              <Combobox.Empty>
                <Group justify="center" gap="xs">
                  <Loader size={14} />
                  Searching cities...
                </Group>
              </Combobox.Empty>
            ) : status === "error" ? (
              <Combobox.Empty>Search unavailable. Try again.</Combobox.Empty>
            ) : status === "empty" ? (
              <Combobox.Empty>No matching US cities.</Combobox.Empty>
            ) : (
              <Combobox.Group label="Search results">
                {options.map((p, i) => (
                  <Combobox.Option
                    value={String(i)}
                    key={p.name + p.lat}
                    aria-label={p.name}
                  >
                    <Group gap={8} wrap="nowrap">
                      <MapPin size={15} color="var(--mantine-color-dimmed)" />
                      <Text size="sm">{p.name.replace(", US", "")}</Text>
                    </Group>
                  </Combobox.Option>
                ))}
              </Combobox.Group>
            )}
          </Combobox.Options>
          {value && browsing && (
            <Combobox.Footer>
              <Button
                variant="subtle"
                size="compact-xs"
                fullWidth
                color="gray"
                onClick={() => {
                  onChange(null);
                  combobox.closeDropdown();
                }}
              >
                Clear selected city
              </Button>
            </Combobox.Footer>
          )}
        </Combobox.Dropdown>
      </Combobox>
    </div>
  );
}
