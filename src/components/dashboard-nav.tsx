"use client"
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Boxes, LayoutDashboard, Flag, FileText, GanttChartSquare, MessageSquareWarning, Settings, Package, BarChart3, Droplet, Truck, Warehouse, MapPinned, UserRoundX } from "lucide-react";
import { SidebarMenu, SidebarMenuItem, SidebarMenuButton } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { moduleForPath } from "@/lib/permissions/registry";
import type { AppPageKey } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useEffect, useRef, useState } from "react";
import { AttendanceNavItem, type AttendanceCounts } from "@/components/attendance-nav";
import type { AttendanceAccess } from "@/components/attendance/sections";

const navItems = [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/dashboard/shipments", label: "Shipments", icon: Flag, pageKey: "shipments" as AppPageKey },
    { href: "/dashboard/dispatches", label: "Dispatches", icon: Truck },
    { href: "/dashboard/production", label: "Production", icon: Package, pageKey: "production" as AppPageKey },
    { href: "/dashboard/maintenance", label: "Maintenance", icon: Package, pageKey: "maintenance" as AppPageKey },
    { href: "/dashboard/oil-status", label: "Oil Status", icon: Droplet, pageKey: "oil_status" as AppPageKey },
    { href: "/dashboard/warehouse", label: "Warehouse 3D", icon: Warehouse },
    { href: "/dashboard/driver-license", label: "Driver License", icon: FileText, pageKey: "licenses" as AppPageKey },
    { href: "/dashboard/tasks", label: "Tasks", icon: GanttChartSquare, pageKey: "tasks" as AppPageKey },
    { href: "/dashboard/productivity", label: "Productivity", icon: BarChart3, pageKey: "productivity" as AppPageKey },
    { href: "/dashboard/attendance", label: "Attendance", icon: MapPinned },
    { href: "/dashboard/staff-status", label: "Staff Status", icon: UserRoundX, pageKey: "staff_status" as AppPageKey },
    { href: "/dashboard/feedback", label: "Feedback", icon: MessageSquareWarning },
    { href: "/dashboard/reports", label: "Reports", icon: FileText },
    { href: "/dashboard/settings", label: "Settings", icon: Settings, pageKey: "settings" as AppPageKey },
];

export function DashboardNav() {
    const pathname = usePathname();
    const { permissions, isLoading, isAdmin } = useAuth();
    const [pendingCount, setPendingCount] = useState<number | null>(null);
    const [animate, setAnimate] = useState(false);
    const prevCountRef = useRef<number | null>(null);
    const [expiringCount, setExpiringCount] = useState<number | null>(null);
    const [expiringAnimate, setExpiringAnimate] = useState(false);
    const prevExpiringRef = useRef<number | null>(null);

    const [pendingLoading, setPendingLoading] = useState<boolean>(false);
    const refreshPendingCount = async () => {
        setPendingLoading(true);
        try {
            const url = typeof window !== 'undefined' ? new URL('/api/tasks/pending-count', window.location.origin).toString() : '/api/tasks/pending-count';
            const res = await fetch(url, { method: 'GET', cache: 'no-store', credentials: 'same-origin' });
            if (res.ok) {
                const data = await res.json();
                const newCount = Number(data?.count ?? 0);
                if (prevCountRef.current !== null && prevCountRef.current !== newCount) {
                    setAnimate(true);
                    setTimeout(() => setAnimate(false), 800);
                }
                prevCountRef.current = newCount;
                setPendingCount(newCount);
            } else {
                setPendingCount(null);
            }
        } catch (err) {
            setPendingCount(null);
            console.error('Failed to load pending task count:', err);
        } finally {
            setPendingLoading(false);
        }
    };

    const [expiringLoading, setExpiringLoading] = useState<boolean>(false);
    const [licensesExpiringCount, setLicensesExpiringCount] = useState<number | null>(null);
    const [licensesAnimate, setLicensesAnimate] = useState(false);
    const prevLicensesRef = useRef<number | null>(null);
    const refreshExpiringCount = async () => {
        setExpiringLoading(true);
        try {
            const url = typeof window !== 'undefined' ? new URL('/api/maintenance/expiring-count', window.location.origin).toString() : '/api/maintenance/expiring-count';
            const res = await fetch(url, { method: 'GET', cache: 'no-store', credentials: 'same-origin' });
            if (res.ok) {
                const data = await res.json();
                const newCount = Number(data?.count ?? 0);
                if (prevExpiringRef.current !== null && prevExpiringRef.current !== newCount) {
                    setExpiringAnimate(true);
                    setTimeout(() => setExpiringAnimate(false), 800);
                }
                prevExpiringRef.current = newCount;
                setExpiringCount(newCount);
            } else {
                setExpiringCount(null);
            }
        } catch (err) {
            setExpiringCount(null);
            console.error('Failed to load expiring maintenance count:', err);
        } finally {
            setExpiringLoading(false);
        }
    };

    const [licensesLoading, setLicensesLoading] = useState<boolean>(false);
    const refreshLicensesExpiringCount = async () => {
        setLicensesLoading(true);
        try {
            const url = typeof window !== 'undefined' ? new URL('/api/licenses/expiring-count?days=60', window.location.origin).toString() : '/api/licenses/expiring-count?days=60';
            const res = await fetch(url, { method: 'GET', cache: 'no-store', credentials: 'same-origin' });
            if (res.ok) {
                const data = await res.json();
                const newCount = Number(data?.count ?? 0);
                if (prevLicensesRef.current !== null && prevLicensesRef.current !== newCount) {
                    setLicensesAnimate(true);
                    setTimeout(() => setLicensesAnimate(false), 800);
                }
                prevLicensesRef.current = newCount;
                setLicensesExpiringCount(newCount);
            } else {
                setLicensesExpiringCount(null);
            }
        } catch (err) {
            setLicensesExpiringCount(null);
            console.error('Failed to load expiring licenses count:', err);
        } finally {
            setLicensesLoading(false);
        }
    };

    // Attendance access also covers read-only report viewers, so it is decided by the API rather than role permissions.
    const [attendanceCount, setAttendanceCount] = useState<number | null>(null);
    const [attendanceCounts, setAttendanceCounts] = useState<AttendanceCounts | null>(null);
    const [attendanceMe, setAttendanceMe] = useState<AttendanceAccess | null>(null);
    // Refreshed every few minutes and when the window comes back into focus, not on every page click.
    useEffect(() => {
        let cancelled = false;
        const load = () =>
            fetch('/api/attendance/pending-count', { cache: 'no-store', credentials: 'same-origin' })
                .then(async (res) => {
                    if (cancelled) return;
                    const data = res.ok ? await res.json() : null;
                    setAttendanceCount(data?.success ? Number(data.count ?? 0) : null);
                    if (data?.success) setAttendanceCounts({ overtime: Number(data.overtime ?? 0), requests: Number(data.requests ?? 0) });
                })
                .catch(() => !cancelled && setAttendanceCount(null));
        void load();
        const timer = setInterval(load, 3 * 60 * 1000);
        const onFocus = () => document.visibilityState === 'visible' && void load();
        document.addEventListener('visibilitychange', onFocus);
        return () => {
            cancelled = true;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', onFocus);
        };
    }, []);
    useEffect(() => {
        if (attendanceCount === null || attendanceMe) return;
        let cancelled = false;
        fetch('/api/attendance/whoami', { cache: 'no-store', credentials: 'same-origin' })
            .then(async (res) => {
                const data = res.ok ? await res.json() : null;
                if (!cancelled && data?.success) setAttendanceMe(data.me);
            })
            .catch(() => undefined);
        return () => { cancelled = true; };
    }, [attendanceCount, attendanceMe]);

    // Initial auto refresh on load, then a one-time refresh after 20s, and no further automatic refreshes
    useEffect(() => {
        let cancelled = false;
        const initial = async () => {
            try {
                await Promise.all([refreshPendingCount(), refreshExpiringCount(), refreshLicensesExpiringCount()]);
            } catch (_) {}
        };
        initial();
        const timer = setTimeout(async () => {
            if (cancelled) return;
            try {
                await Promise.all([refreshPendingCount(), refreshExpiringCount(), refreshLicensesExpiringCount()]);
            } catch (_) {}
        }, 20000);
        return () => { cancelled = true; clearTimeout(timer); };
    }, []);

    // Helper function to check if user has view permission for a page
    const hasViewPermission = (pageKey: AppPageKey): boolean => {
        if (isAdmin) return true;
        if (!permissions) return false;
        const pagePermissions = permissions[pageKey];
        return Array.isArray(pagePermissions) && pagePermissions.includes('view');
    };

    // Filter navigation items based on permissions
    // Every item belongs to a registry module; anything unregistered is Admin only (deny by default).
    const filteredNavItems = isLoading
        ? []
        : navItems.filter(item => {
            if (item.href === "/dashboard/attendance") return attendanceCount !== null;
            if (item.href === "/dashboard/settings") return hasViewPermission("settings") || hasViewPermission("user_management");
            const key = item.pageKey ?? moduleForPath(item.href)?.key;
            return key ? hasViewPermission(key) : isAdmin;
        });

    return (
        <div className="flex flex-col h-full">
            <div className="flex items-center gap-2 px-4 py-4 border-b">
                 <Boxes className="h-7 w-7 text-primary" />
                <h1 className="text-xl font-bold font-headline group-data-[collapsible=icon]:hidden">
                    WAREOPS
                </h1>
            </div>
            <div className="flex-1 overflow-y-auto">
                <SidebarMenu className="p-2">
                    {filteredNavItems.map((item) => item.href === "/dashboard/attendance" ? (
                        <AttendanceNavItem key={item.href} counts={attendanceCounts} me={attendanceMe} />
                    ) : (
                        <SidebarMenuItem key={item.href}>
                            <SidebarMenuButton 
                                asChild
                                isActive={pathname === item.href}
                                tooltip={{children: item.label}}
                            >
                                <Link href={item.href} prefetch={false}>
                                    <item.icon />
                                    <span className="flex items-center gap-2">
                                        {item.label}
                                        {item.href === "/dashboard/tasks" && (pendingCount !== null && pendingCount > 0) && (
                                            <Tooltip>
                                                <TooltipTrigger asChild>
                                                    <Badge
                                                        variant="destructive"
                                                        className={cn(
                                                            "ml-1 px-1.5 py-0.5 text-[11px] rounded-sm",
                                                            animate && "animate-bounce",
                                                        )}
                                                        aria-live="polite"
                                                        aria-atomic="true"
                                                        aria-label={`Pending tasks requiring action: ${pendingCount ?? 'unknown'}`}
                                                        role="status"
                                                    >
                                                        {pendingCount}
                                                    </Badge>
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    {pendingCount === null ? 'Error loading task count' : 'Pending tasks requiring action'}
                                                </TooltipContent>
                                            </Tooltip>
                                        )}
                                        {item.href === "/dashboard/maintenance" && (expiringCount !== null && expiringCount > 0) && (
                                            <Tooltip>
                                                <TooltipTrigger asChild>
                                                    <Badge
                                                        variant="destructive"
                                                        className={cn(
                                                            "ml-1 px-1.5 py-0.5 text-[11px] rounded-sm",
                                                            expiringAnimate && "animate-bounce",
                                                        )}
                                                        aria-live="polite"
                                                        aria-atomic="true"
                                                        aria-label={`Expiring maintenance items within 60 days: ${expiringCount ?? 'unknown'}`}
                                                        role="status"
                                                    >
                                                        {expiringCount}
                                                    </Badge>
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    {expiringCount === null ? 'Error loading expiring count' : 'Due within 60 days'}
                                                </TooltipContent>
                                            </Tooltip>
                                        )}
                                        {item.href === "/dashboard/driver-license" && (licensesExpiringCount !== null && licensesExpiringCount > 0) && (
                                            <Tooltip>
                                                <TooltipTrigger asChild>
                                                    <Badge
                                                        variant="destructive"
                                                        className={cn(
                                                            "ml-1 px-1.5 py-0.5 text-[11px] rounded-sm",
                                                            licensesAnimate && "animate-bounce",
                                                        )}
                                                        aria-live="polite"
                                                        aria-atomic="true"
                                                        aria-label={`Expiring soon licenses (≤60d): ${licensesExpiringCount ?? 'unknown'}`}
                                                        role="status"
                                                    >
                                                        {licensesExpiringCount}
                                                    </Badge>
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    {licensesExpiringCount === null ? 'Error loading expiring licenses' : 'Due within 60 days'}
                                                </TooltipContent>
                                            </Tooltip>
                                        )}
                                    </span>
                                </Link>
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                    ))}
                </SidebarMenu>
            </div>
        </div>
    );
}
