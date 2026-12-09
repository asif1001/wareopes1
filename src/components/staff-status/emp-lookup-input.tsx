"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { searchStaffMaster, type StaffMasterRecord } from "@/lib/staff-status/staff-master";
import { cn } from "@/lib/utils";

type Props = {
  mode: "empNo" | "empName";
  value: string;
  staffMaster: StaffMasterRecord[];
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onPick: (record: StaffMasterRecord) => void;
};

export function EmpLookupInput({
  mode,
  value,
  staffMaster,
  disabled,
  className,
  placeholder,
  onChange,
  onPick,
}: Props) {
  const [open, setOpen] = useState(false);

  const matches = useMemo(() => {
    if (!open || !staffMaster.length) return [];
    return searchStaffMaster(staffMaster, value, 8);
  }, [open, staffMaster, value]);

  return (
    <div className="relative">
      <Input
        value={value}
        disabled={disabled}
        className={cn(className)}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          // Allow click on suggestion before closing
          window.setTimeout(() => setOpen(false), 150);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
      />
      {open && matches.length > 0 && (
        <div className="absolute left-0 top-full z-30 max-h-40 w-[min(22rem,70vw)] overflow-auto rounded-md border bg-white text-sm shadow-md">
          {matches.map((p) => (
            <button
              key={p.id}
              type="button"
              className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-slate-50"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(p);
                setOpen(false);
              }}
            >
              <span className="font-medium tabular-nums">{p.empNo}</span>
              <span className="truncate text-muted-foreground">{p.empName}</span>
              <span className="shrink-0 text-[10px] text-muted-foreground">
                {p.weekOff1}
                {p.weekOff2 ? `/${p.weekOff2}` : ""}
              </span>
            </button>
          ))}
          {mode === "empNo" ? null : null}
        </div>
      )}
    </div>
  );
}
