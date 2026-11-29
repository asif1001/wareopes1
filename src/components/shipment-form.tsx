
"use client"

import { useEffect, useState, useActionState, useRef } from "react";
import { useForm, useFieldArray, Controller } from "react-hook-form";
import { useToast } from "@/hooks/use-toast";
import { format, parseISO } from 'date-fns';
import { Button } from "@/components/ui/button";
import {
    Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, DialogClose
} from "@/components/ui/dialog";
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PlusCircle, Edit, CalendarIcon, Trash2, Loader2, AlertCircle } from "lucide-react";
import type { SerializableShipment, Source, ContainerSize, Branch, ShipmentStatus } from "@/lib/types";
import { saveShipmentAction, deleteShipmentAction } from "@/app/dashboard/shipments/actions";
import { cn } from "@/lib/utils";
import { useFormStatus } from "react-dom";
import { useAuth } from '@/contexts/AuthContext';
import { useCan } from '@/hooks/use-can';



function DatePickerField({ name, control, label, required }: { name: any, control: any, label: string, required?: boolean }) {
    const [open, setOpen] = useState(false);
    
    return (
        <div className="space-y-2">
            <Label>
                {label}
                {required && '*'}
            </Label>
            <Controller name={name} control={control} render={({ field }) => (
                <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger asChild>
                        <Button
                            variant={"outline"}
                            className={cn(
                                "w-full justify-start text-left font-normal",
                                !field.value && "text-muted-foreground"
                            )}
                        >
                            <CalendarIcon className="mr-2 h-4 w-4" />
                            {field.value ? format(field.value, "PPP") : <span>Pick a date</span>}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                        <Calendar
                            mode="single"
                            selected={field.value}
                            onSelect={(date) => {
                                field.onChange(date);
                                setOpen(false);
                            }}
                            initialFocus
                        />
                    </PopoverContent>
                </Popover>
            )} />
        </div>
    );
}

const parseShipmentData = (shipment?: SerializableShipment): ShipmentFormData | undefined => {
    if (!shipment) return undefined;
    
    const parseDate = (dateStr: string | null | undefined): Date | null | undefined => {
        return dateStr ? parseISO(dateStr) : null;
    }

    return {
        id: shipment.id,
        source: shipment.source,
        invoice: shipment.invoice,
        billOfLading: shipment.billOfLading,
        containers: shipment.containers.length > 0 ? shipment.containers : [{ id: '1', size: "", quantity: 1 }],
        bahrainEta: parseISO(shipment.bahrainEta),
        originalDocumentReceiptDate: parseDate(shipment.originalDocumentReceiptDate),
        actualBahrainEta: parseDate(shipment.actualBahrainEta),
        lastStorageDay: parseDate(shipment.lastStorageDay),
        whEtaRequestedByParts: parseDate(shipment.whEtaRequestedByParts),
        whEtaConfirmedByLogistics: parseDate(shipment.whEtaConfirmedByLogistics),
        cleared: shipment.cleared,
        actualClearedDate: parseDate(shipment.actualClearedDate),
        completedDate: parseDate(shipment.completedDate),
        totalCases: shipment.totalCases,
        domLines: shipment.domLines,
        bulkLines: shipment.bulkLines,
        generalRemark: shipment.generalRemark,
        remark: shipment.remark || '',
        status: shipment.status,
        branch: shipment.branch || '',
    };
}

function SubmitButton({ isEditMode }: { isEditMode: boolean }) {
    const { pending } = useFormStatus();
    return (
        <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isEditMode ? 'Save Changes' : 'Create Shipment'}
        </Button>
    )
}

function DeleteButton({ shipmentId, onDeleted }: { shipmentId: string, onDeleted: () => void }) {
    const { toast } = useToast();
    const [pending, setPending] = useState(false);

    const handleDelete = async () => {
        setPending(true);
        const result = await deleteShipmentAction(shipmentId);
        setPending(false);
        if (result.success) {
            toast({ title: "Shipment deleted successfully!" });
            onDeleted();
        } else {
            toast({ title: "Error", description: result.error, variant: "destructive" });
        }
    }

    return (
         <AlertDialog>
            <AlertDialogTrigger asChild>
                <Button type="button" variant="destructive" className="mr-auto">
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete Shipment
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                    <AlertDialogDescription>
                        This action cannot be undone. This will permanently delete the shipment
                        and remove its data from our servers.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDelete} disabled={pending}>
                         {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Continue
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )
}


export function ShipmentForm({
    shipment, isEditMode = false, sources, containerSizes, branches
}: {
    shipment?: SerializableShipment;
    isEditMode?: boolean;
    sources: Source[];
    containerSizes: ContainerSize[];
    branches: Branch[];
}) {
    const [open, setOpen] = useState(false);
    const [completePromptOpen, setCompletePromptOpen] = useState(false);
    const [completePromptDate, setCompletePromptDate] = useState<Date | undefined>(new Date());
    const [statusBeforeComplete, setStatusBeforeComplete] = useState<ShipmentStatus>("WIP");
    const [actionState, formAction] = useActionState(saveShipmentAction, { success: false, error: null });
    const { toast } = useToast();
    const { user, refreshUser } = useAuth();

    useEffect(() => {
        if (user && !(user as any).permissions) {
            // Ensure we have latest permissions after login/role changes
            refreshUser().catch(() => {});
        }
    }, [user, refreshUser]);

    const can = useCan();
    const canDelete = can('shipments', 'delete');

    const form = useForm<ShipmentFormData>({
        defaultValues: parseShipmentData(shipment) || {
            source: 'TMC',
            invoice: '',
            billOfLading: '',
            containers: [{ id: '1', size: "40ft", quantity: 1 }],
            cleared: false,
            completedDate: null,
            totalCases: 0,
            domLines: 0,
            bulkLines: 0,
            generalRemark: '',
            remark: '',
            status: 'Not Arrived',
            branch: '',
        },
    });

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "containers",
    });

    const watchContainers = form.watch("containers");
    const numContainers = watchContainers.reduce((acc, curr) => acc + (Number(curr.quantity) || 0), 0);
    const watchDomLines = form.watch("domLines", 0);
    const watchBulkLines = form.watch("bulkLines", 0);
    const totalLines = (Number(watchDomLines) || 0) + (Number(watchBulkLines) || 0);
    const watchCleared = form.watch("cleared");
    const watchStatus = form.watch("status");

    useEffect(() => {
        if (actionState.success) {
            setOpen(false);
            form.reset();
            toast({
                title: `Shipment ${isEditMode ? 'updated' : 'created'} successfully!`,
                description: "The shipment has been saved.",
            });
        }
    }, [actionState, isEditMode, toast, form]);

    // Auto-set status to Arrived only if current status is Not Arrived
    useEffect(() => {
        if (watchCleared && watchStatus === 'Not Arrived') {
            form.setValue('status', 'Arrived');
        }
    }, [watchCleared, watchStatus, form]);

     useEffect(() => {
        if (open) {
            actionState.error = null;
            actionState.success = false;
            const defaultValues = parseShipmentData(shipment) || {
                source: 'TMC',
                invoice: '',
                billOfLading: '',
                containers: [{ id: '1', size: "40ft", quantity: 1 }],
                cleared: false,
                completedDate: null,
                totalCases: 0,
                domLines: 0,
                bulkLines: 0,
                generalRemark: '',
                remark: '',
                status: 'Not Arrived',
                branch: '',
            };
            form.reset(defaultValues);
        }
    }, [open, shipment, form, actionState]);
    
    const getISODateString = (date: Date | null | undefined) => {
        return date ? format(date, 'yyyy-MM-dd') : '';
    }

    const handleDeleted = () => {
        setOpen(false);
    }

    if (!can('shipments', isEditMode ? 'edit' : 'add')) return null;

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                {isEditMode ? (
                    <Button variant="ghost" size="icon"><Edit className="h-4 w-4" /></Button>
                ) : (
                    <Button variant="default" size="lg" className="gap-2 rounded-lg shadow-sm hover:shadow-md">
                        <PlusCircle className="h-5 w-5" />
                        <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">
                            Create Shipment
                        </span>
                    </Button>
                )}
            </DialogTrigger>
            <DialogContent className="max-w-6xl h-[90vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>{isEditMode ? "Edit Shipment" : "Create New Shipment"}</DialogTitle>
                    <DialogDescription>
                        Fill in the details below. All fields with * are required.
                    </DialogDescription>
                </DialogHeader>
                <form 
                    action={formAction}
                    className="flex-grow overflow-y-auto space-y-4 pr-6"
                >
                 {actionState.error && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertTitle>Error</AlertTitle>
                        <AlertDescription>{actionState.error}</AlertDescription>
                    </Alert>
                )}
                    <input type="hidden" name="id" value={form.getValues("id") || ""} />
                    <input type="hidden" name="containers" value={JSON.stringify(watchContainers)} />
                    <input type="hidden" name="cleared" value={String(watchCleared)} />
                    
                    <input type="hidden" name="bahrainEta" value={getISODateString(form.watch('bahrainEta'))} />
                    <input type="hidden" name="originalDocumentReceiptDate" value={getISODateString(form.watch('originalDocumentReceiptDate'))} />
                    <input type="hidden" name="actualBahrainEta" value={getISODateString(form.watch('actualBahrainEta'))} />
                    <input type="hidden" name="lastStorageDay" value={getISODateString(form.watch('lastStorageDay'))} />
                    <input type="hidden" name="whEtaRequestedByParts" value={getISODateString(form.watch('whEtaRequestedByParts'))} />
                    <input type="hidden" name="whEtaConfirmedByLogistics" value={getISODateString(form.watch('whEtaConfirmedByLogistics'))} />
                    <input type="hidden" name="actualClearedDate" value={getISODateString(form.watch('actualClearedDate'))} />
                    <input type="hidden" name="completedDate" value={getISODateString(form.watch('completedDate'))} />

                    <input type="hidden" name="source" value={form.watch('source') || ''} />
                    <input type="hidden" name="status" value={form.watch('status') || 'Not Arrived'} />
                    <input type="hidden" name="branch" value={form.watch('branch') || ''} />


                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-4">
                        <div className="space-y-4">
                            <Card>
                                <CardHeader><CardTitle>Identifiers</CardTitle></CardHeader>
                                <CardContent className="space-y-4">
                                     <div className="space-y-2">
                                        <Label htmlFor="source">Source*</Label>
                                        <Controller name="source" control={form.control} render={({ field }) => (
                                            <Select onValueChange={field.onChange} defaultValue={field.value} name={field.name}>
                                                <SelectTrigger><SelectValue placeholder="Select a source" /></SelectTrigger>
                                                <SelectContent>
                                                    {sources.map(s => <SelectItem key={s.id} value={s.shortName}>{s.shortName}</SelectItem>)}
                                                </SelectContent>
                                            </Select>
                                        )} />
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="space-y-2">
                                            <Label htmlFor="invoice">Invoice*</Label>
                                            <Input id="invoice" {...form.register("invoice")} className="uppercase" />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="billOfLading">Bill of Lading*</Label>
                                            <Input id="billOfLading" {...form.register("billOfLading")} className="uppercase" />
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                            <Card>
                                <CardHeader>
                                    <CardTitle>Containers*</CardTitle>
                                    <CardDescription>Total Containers: {numContainers}</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <div className="space-y-2">
                                        {fields.map((field, index) => (
                                            <div key={field.id} className="flex items-center gap-2">
                                                <Controller name={`containers.${index}.quantity`} control={form.control} render={({ field }) => (
                                                    <Input type="number" {...field} placeholder="Qty" className="w-24" min={1} />
                                                )} />
                                                <Controller name={`containers.${index}.size`} control={form.control} render={({ field }) => (
                                                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                                                        <SelectTrigger><SelectValue placeholder="Select Size" /></SelectTrigger>
                                                        <SelectContent>
                                                            {containerSizes.map(s => <SelectItem key={s.id} value={s.size}>{s.size}</SelectItem>)}
                                                        </SelectContent>
                                                    </Select>
                                                )} />
                                                <Button type="button" variant="ghost" size="icon" onClick={() => remove(index)} disabled={fields.length <= 1}>
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        ))}
                                    </div>
                                    <Button type="button" variant="outline" size="sm" onClick={() => append({ id: (fields.length + 1).toString(), size: '', quantity: 1 })} className="mt-4">
                                        <PlusCircle className="mr-2 h-4 w-4" /> Add Container
                                    </Button>
                                </CardContent>
                            </Card>
                             <Card>
                                <CardHeader><CardTitle>Counts</CardTitle></CardHeader>
                                <CardContent className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                    <div className="space-y-2">
                                        <Label htmlFor="totalCases">Total Cases*</Label>
                                        <Input id="totalCases" type="number" {...form.register("totalCases", { valueAsNumber: true })} />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="domLines">DOM Lines*</Label>
                                        <Input id="domLines" type="number" {...form.register("domLines", { valueAsNumber: true })} />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="bulkLines">Bulk Lines*</Label>
                                        <Input id="bulkLines" type="number" {...form.register("bulkLines", { valueAsNumber: true })} />
                                    </div>
                                    <div className="space-y-2">
                                        <Label>Total Lines</Label>
                                        <Input value={totalLines} readOnly disabled />
                                    </div>
                                </CardContent>
                            </Card>
                        </div>
                        <div className="space-y-4">
                            <Card>
                                <CardHeader><CardTitle>Key Dates & Status</CardTitle></CardHeader>
                                <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <DatePickerField name="bahrainEta" control={form.control} label="Bahrain ETA" required />
                                    <DatePickerField name="actualBahrainEta" control={form.control} label="Actual Bahrain ETA" />
                                    <DatePickerField name="originalDocumentReceiptDate" control={form.control} label="Original Doc Receipt Date" />
                                    <DatePickerField name="lastStorageDay" control={form.control} label="Last Storage Date" />
                                    <DatePickerField name="whEtaRequestedByParts" control={form.control} label="W/H ETA (Requested)" />
                                    <DatePickerField name="whEtaConfirmedByLogistics" control={form.control} label="W/H ETA (Confirmed)" />
                                    <div className="space-y-2">
                                        <Label>Cleared</Label>
                                        <Controller name="cleared" control={form.control} render={({ field }) => (
                                            <Select onValueChange={(value) => field.onChange(value === 'true')} defaultValue={String(field.value)}>
                                                <SelectTrigger><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="true">Yes</SelectItem>
                                                    <SelectItem value="false">No</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        )} />
                                    </div>

                                    <div className="space-y-2">
                                        <Label>Status*</Label>
                                        <Controller name="status" control={form.control} render={({ field }) => (
                                            <Select
                                                value={field.value}
                                                onValueChange={(value) => {
                                                    if (value === "Completed" && field.value !== "Completed") {
                                                        setStatusBeforeComplete(field.value || "WIP");
                                                        setCompletePromptDate(
                                                            form.getValues("completedDate") || new Date()
                                                        );
                                                        setCompletePromptOpen(true);
                                                        return;
                                                    }
                                                    if (value !== "Completed") {
                                                        form.setValue("completedDate", null);
                                                    }
                                                    field.onChange(value);
                                                }}
                                            >
                                                <SelectTrigger><SelectValue placeholder="Select a status" /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="Not Arrived">Not Arrived</SelectItem>
                                                    <SelectItem value="Arrived">Arrived</SelectItem>
                                                    <SelectItem value="WIP">WIP</SelectItem>
                                                    <SelectItem value="Completed">Completed</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        )} />
                                    </div>

                                    <div className="space-y-2">
                                        <Label htmlFor="branch">Branch</Label>
                                        <Controller name="branch" control={form.control} render={({ field }) => (
                                            <Select onValueChange={field.onChange} value={field.value || undefined}>
                                                <SelectTrigger><SelectValue placeholder="Select a branch" /></SelectTrigger>
                                                <SelectContent>
                                                    {branches?.map(b => <SelectItem key={b.id} value={b.id}>{b.name} ({b.code})</SelectItem>)}
                                                </SelectContent>
                                            </Select>
                                        )} />
                                    </div>
                                    <div className="space-y-1">
                                        <DatePickerField name="actualClearedDate" control={form.control} label="Actual Cleared Date" required={watchCleared} />
                                        {isEditMode && (
                                            (() => {
                                                const watched = form.watch('actualClearedDate');
                                                const watchedISO = watched ? format(watched, 'yyyy-MM-dd') : '';
                                                const initialISO = shipment?.actualClearedDate ? format(parseISO(shipment.actualClearedDate), 'yyyy-MM-dd') : '';
                                                const changed = !!watchedISO && watchedISO !== initialISO;
                                                const lastBy = shipment?.updatedBy || '';
                                                const currentBy = (user as any)?.fullName || (user as any)?.name || '';
                                                const text = changed ? (currentBy ? `Updated by ${currentBy}` : '') : (lastBy ? `Last updated by ${lastBy}` : '');
                                                return text ? (<p className="text-xs text-muted-foreground">{text}</p>) : null;
                                            })()
                                        )}
                                    </div>
                                    {watchStatus === "Completed" ? (
                                        <DatePickerField
                                            name="completedDate"
                                            control={form.control}
                                            label="Completed Date"
                                            required
                                        />
                                    ) : null}
                                </CardContent>
                            </Card>
                             <Card>
                                <CardHeader><CardTitle>Remarks</CardTitle></CardHeader>
                                <CardContent className="space-y-4">
                                     <div className="space-y-2">
                                        <Label htmlFor="generalRemark">General Remark*</Label>
                                        <Textarea id="generalRemark" {...form.register("generalRemark")} rows={3} />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="remark">Internal Remark</Label>
                                        <Textarea id="remark" {...form.register("remark")} rows={3} />
                                    </div>
                                </CardContent>
                            </Card>
                        </div>
                    </div>
                 <DialogFooter className="mt-4 sticky bottom-0 bg-background pt-4 flex justify-between w-full">
                    <div>
                        {isEditMode && shipment?.id && canDelete && <DeleteButton shipmentId={shipment.id} onDeleted={handleDeleted} />}
                    </div>
                    <div className="flex gap-2">
                        <DialogClose asChild>
                            <Button type="button" variant="outline">Cancel</Button>
                        </DialogClose>
                        <SubmitButton isEditMode={isEditMode} />
                    </div>
                </DialogFooter>
                </form>
            </DialogContent>

            <AlertDialog
                open={completePromptOpen}
                onOpenChange={(next) => {
                    setCompletePromptOpen(next);
                    if (!next && form.getValues("status") !== "Completed") {
                        form.setValue("status", statusBeforeComplete);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>When was this shipment completed?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Enter the date the shipment was finished. This is saved as the End Date on the Progress tab.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="py-2">
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button
                                    variant="outline"
                                    className={cn(
                                        "w-full justify-start text-left font-normal",
                                        !completePromptDate && "text-muted-foreground"
                                    )}
                                >
                                    <CalendarIcon className="mr-2 h-4 w-4" />
                                    {completePromptDate
                                        ? format(completePromptDate, "PPP")
                                        : "Pick a date"}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0">
                                <Calendar
                                    mode="single"
                                    selected={completePromptDate}
                                    onSelect={(date) => setCompletePromptDate(date)}
                                    initialFocus
                                />
                            </PopoverContent>
                        </Popover>
                    </div>
                    <AlertDialogFooter>
                        <AlertDialogCancel
                            onClick={() => {
                                form.setValue("status", statusBeforeComplete);
                                setCompletePromptOpen(false);
                            }}
                        >
                            Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                if (!completePromptDate) {
                                    e.preventDefault();
                                    toast({
                                        title: "Completed date required",
                                        description: "Pick the date this shipment was completed.",
                                        variant: "destructive",
                                    });
                                    return;
                                }
                                form.setValue("completedDate", completePromptDate);
                                form.setValue("status", "Completed");
                                setCompletePromptOpen(false);
                            }}
                        >
                            Confirm
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Dialog>
    );
}

export type ShipmentFormData = {
  id?: string;
  source: string;
  invoice: string;
  billOfLading: string;
  containers: { id: string; size: string; quantity: number }[];
  bahrainEta?: Date;
  originalDocumentReceiptDate?: Date | null;
  actualBahrainEta?: Date | null;
  lastStorageDay?: Date | null;
  whEtaRequestedByParts?: Date | null;
  whEtaConfirmedByLogistics?: Date | null;
  cleared: boolean;
  actualClearedDate?: Date | null;
  completedDate?: Date | null;
  totalCases: number;
  domLines: number;
  bulkLines: number;
  generalRemark: string;
  remark: string;
  status: ShipmentStatus;
  branch?: string;
};
