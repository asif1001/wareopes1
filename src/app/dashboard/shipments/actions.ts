
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { addShipment, updateShipment, isInvoiceUnique, updateShipmentBookings, deleteShipment, getShipmentsByDateRange, getShipmentById } from "@/lib/firebase/firestore";
import type { Shipment, Container, ContainerBooking, SerializableShipment, ShipmentStatusChange } from "@/lib/types";
import { format } from "date-fns";
import { actionDenied, getAccess } from '@/lib/permissions/server';

const shipmentSchema = z.object({
    id: z.string().optional().nullable(),
    source: z.string().min(1, "Source is required"),
    invoice: z.string().min(1, "Invoice is required"),
    billOfLading: z.string().min(1, "Bill of Lading is required"),
    containers: z.string().transform(val => JSON.parse(val) as Container[]).refine(val => val.length > 0, {message: "At least one container is required"}),
    bahrainEta: z.string().min(1, "Bahrain ETA is required"),
    originalDocumentReceiptDate: z.string().optional().nullable(),
    actualBahrainEta: z.string().optional().nullable(),
    lastStorageDay: z.string().optional().nullable(),
    whEtaRequestedByParts: z.string().optional().nullable(),
    whEtaConfirmedByLogistics: z.string().optional().nullable(),
    // Status & Branch
    status: z.enum(['Not Arrived','Arrived','WIP','Completed']).default('Not Arrived'),
    branch: z.string().optional(),
    cleared: z.string().transform(val => val === 'true'),
    actualClearedDate: z.string().optional().nullable(),
    completedDate: z.string().optional().nullable(),
    totalCases: z.coerce.number().int().min(0, "Total Cases must be a non-negative number."),
    domLines: z.coerce.number().int().min(0, "DOM Lines must be a non-negative number."),
    bulkLines: z.coerce.number().int().min(0, "Bulk Lines must be a non-negative number."),
    generalRemark: z.string().optional().default(''),
    remark: z.string().optional(),
}).refine(data => {
    if (data.cleared && !data.actualClearedDate) {
        return false;
    }
    return true;
}, {
    message: "Actual Cleared Date is required when Cleared is 'Yes'",
    path: ["actualClearedDate"],
}).refine(data => {
    if (data.status === 'Completed' && !data.completedDate) {
        return false;
    }
    return true;
}, {
    message: "Completed date is required when status is Completed",
    path: ["completedDate"],
});


export async function saveShipmentAction(
    prevState: { success: boolean, error: string | null, fieldErrors?: { [key: string]: string[] } },
    formData: FormData
): Promise<{ success: boolean, error: string | null, fieldErrors?: { [key: string]: string[] } }> {
  const denied = await actionDenied('shipments', formData.get('id') ? 'edit' : 'add');
  if (denied) return { success: false, error: denied };
  try {
        const rawData = Object.fromEntries(formData.entries());
        
        const validated = shipmentSchema.safeParse(rawData);

        if (!validated.success) {
            console.error("Validation failed:", validated.error.flatten());
            const fieldErrors = validated.error.flatten().fieldErrors;
            const firstError = Object.values(fieldErrors)[0]?.[0];
            return { success: false, error: firstError || "Invalid form data.", fieldErrors };
        }

        const data = validated.data;
        const shipmentId = data.id || undefined;

        const invoiceIsUnique = await isInvoiceUnique(data.invoice, shipmentId);
        if (!invoiceIsUnique) {
            return { success: false, error: "This invoice number is already in use." };
        }

        const numContainers = data.containers.reduce((acc, c) => acc + c.quantity, 0);
        const totalLines = data.domLines + data.bulkLines;

        // Convert date strings to Date objects where applicable
        // Resolve current user name for provenance
        const currentUserName: string = (await getAccess())?.name ?? 'current-user';

        const shipmentData: Omit<Shipment, 'id' | 'createdAt' | 'updatedAt' | 'bookings'> = {
            ...data,
            bahrainEta: new Date(data.bahrainEta),
            originalDocumentReceiptDate: data.originalDocumentReceiptDate ? new Date(data.originalDocumentReceiptDate) : null,
            actualBahrainEta: data.actualBahrainEta ? new Date(data.actualBahrainEta) : null,
            lastStorageDay: data.lastStorageDay ? new Date(data.lastStorageDay) : null,
            whEtaRequestedByParts: data.whEtaRequestedByParts ? new Date(data.whEtaRequestedByParts) : null,
            whEtaConfirmedByLogistics: data.whEtaConfirmedByLogistics ? new Date(data.whEtaConfirmedByLogistics) : null,
            actualClearedDate: data.actualClearedDate ? new Date(data.actualClearedDate) : null,
            completedDate: data.completedDate ? new Date(data.completedDate) : null,
            numContainers,
            totalLines,
            createdBy: currentUserName,
            updatedBy: currentUserName,
        };

        // Automatically set status to Arrived only on initial assignment
        if (shipmentData.cleared && (shipmentData.status === 'Not Arrived' || !shipmentData.status)) {
            shipmentData.status = 'Arrived';
        }

        if (shipmentId) {
            const previous = await getShipmentById(shipmentId);
            if (previous && previous.status !== shipmentData.status) {
                const priorHistory: ShipmentStatusChange[] = (previous.statusHistory || []).map((entry) => ({
                    at: new Date(entry.at),
                    by: entry.by,
                    from: entry.from,
                    to: entry.to,
                }));
                shipmentData.statusHistory = [
                    ...priorHistory,
                    {
                        at: new Date(),
                        by: currentUserName,
                        from: previous.status,
                        to: shipmentData.status,
                    },
                ].slice(-100);
            } else if (previous?.statusHistory?.length) {
                shipmentData.statusHistory = previous.statusHistory.map((entry) => ({
                    at: new Date(entry.at),
                    by: entry.by,
                    from: entry.from,
                    to: entry.to,
                }));
            }
            await updateShipment(shipmentId, shipmentData);
        } else {
            await addShipment(shipmentData);
        }

        revalidatePath("/dashboard/shipments");
        revalidatePath("/dashboard");
        return { success: true, error: null };
    } catch (e: any) {
        console.error(e);
        return { success: false, error: e.message || "An unknown error occurred." };
    }
}

const bookingSchema = z.object({
    containerNo: z.string().min(1, "Container No is required"),
    bookingDate: z.string().min(1, "Booking Date is required").transform(str => new Date(str)),
});

const containerBookingsSchema = z.object({
    shipmentId: z.string().min(1, "Shipment ID is required"),
    bookings: z.string().transform(val => JSON.parse(val) as any[]).pipe(z.array(bookingSchema)),
});


export async function saveContainerBookingsAction(
    prevState: { success: boolean, error: string | null },
    formData: FormData
): Promise<{ success: boolean, error: string | null }> {
    const denied = await actionDenied('shipments', 'edit');
    if (denied) return { success: false, error: denied };
     try {
        const rawData = Object.fromEntries(formData.entries());
        const validated = containerBookingsSchema.safeParse(rawData);

        if (!validated.success) {
            const firstError = Object.values(validated.error.flatten().fieldErrors)[0]?.[0];
            return { success: false, error: firstError || "Invalid booking data." };
        }
        
        const { shipmentId, bookings } = validated.data;

        await updateShipmentBookings(shipmentId, bookings);

        revalidatePath("/dashboard/shipments");
        return { success: true, error: null };
    } catch (e: any) {
        console.error(e);
        return { success: false, error: e.message || "An unknown error occurred." };
    }
}

export async function deleteShipmentAction(id: string): Promise<{ success: boolean, error: string | null }> {
    try {
        const denied = await actionDenied('shipments', 'delete');
        if (denied) return { success: false, error: denied };

        await deleteShipment(id);
        revalidatePath("/dashboard/shipments");
        return { success: true, error: null };
    } catch (e: any) {
        console.error(e);
        return { success: false, error: e.message || "An unknown error occurred." };
    }
}


const dateRangeSchema = z.object({
    from: z.date(),
    to: z.date(),
});

function escapeCsvCell(cell: any): string {
    if (cell === null || cell === undefined) {
        return '';
    }
    const str = String(cell);
    // If the string contains a comma, double quote, or newline, wrap it in double quotes.
    if (/[",\r\n]/.test(str)) {
        // Within a double-quoted string, any double quote must be escaped by another double quote.
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}


function convertToCsv(shipments: SerializableShipment[]): string {
    if (shipments.length === 0) {
        return "";
    }
    const headers = [
        "Invoice", "Bill of Lading", "Source", "Containers", "Bahrain ETA", 
        "Actual Bahrain ETA", "Cleared", "Actual Cleared Date", "Total Cases",
        "DOM Lines", "Bulk Lines", "Total Lines", "General Remark"
    ];
    
    const rows = shipments.map(s => [
        s.invoice,
        s.billOfLading,
        s.source,
        s.containers.map(c => `${c.quantity}x${c.size}`).join('; '),
        s.bahrainEta ? format(new Date(s.bahrainEta), 'yyyy-MM-dd') : '',
        s.actualBahrainEta ? format(new Date(s.actualBahrainEta), 'yyyy-MM-dd') : '',
        s.cleared ? 'Yes' : 'No',
        s.actualClearedDate ? format(new Date(s.actualClearedDate), 'yyyy-MM-dd') : '',
        s.totalCases,
        s.domLines,
        s.bulkLines,
        s.totalLines,
        s.generalRemark,
    ]);

    const headerRow = headers.map(escapeCsvCell).join(',');
    const dataRows = rows.map(row => row.map(escapeCsvCell).join(','));

    return [headerRow, ...dataRows].join('\n');
}

export async function exportShipmentsAction(
    prevState: { csv?: string; error?: string },
    formData: FormData
): Promise<{ csv?: string; error?: string }> {
    const denied = await actionDenied('shipments', 'export');
    if (denied) return { error: denied };
    try {
        const fromDate = formData.get('from');
        const toDate = formData.get('to');

        if (!fromDate || !toDate) {
            return { error: "Please select a valid date range." };
        }

        const validated = dateRangeSchema.safeParse({ from: new Date(fromDate as string), to: new Date(toDate as string) });

        if (!validated.success) {
            return { error: "Invalid date range provided." };
        }
        
        const shipments = await getShipmentsByDateRange(validated.data.from, validated.data.to);
        const csv = convertToCsv(shipments);
        
        return { csv };

    } catch (e: any) {
        console.error("Export error:", e);
        return { error: e.message || "Failed to export shipments." };
    }
}