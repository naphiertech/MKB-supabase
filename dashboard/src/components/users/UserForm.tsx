import { cloneElement, isValidElement, useEffect, useId, useMemo, useState, useRef } from "react";
import {
  Upload,
  Eye,
  EyeOff,
  Sparkles,
  Camera,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Trash2,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ShieldCheck,
  MapPin,
} from "lucide-react";
import type { AppUser, UserRole, Zone } from "../../services/types";
import { pushToast } from "../../hooks/useToast";
import { useAuth } from "../../hooks/useAuth";
import { useHub } from "../../context/HubContext";
import { PROVINCES, PHILIPPINES_LOCATIONS } from "../../lib/phLocations";
import {
  ensureScriptsLoaded,
  loadFaceModels,
  getDescriptorFromUrl,
  extractEnrollmentFaceDescriptor,
} from "../../lib/faceAi";
import { biometricPreloadPriority } from "../../lib/biometricPreloadScheduler";
import { FaceCaptureModal } from "./FaceCaptureModal";
import {
  type EditableRole,
  type Shift,
  type FormState,
  type FormErrors,
  isValidFaceDescriptor,
  generateMkbId,
  compressBase64Image,
  filterZonesForRiderHub,
  resolveInitialRiderHubId,
  validate,
  formatPhoneNumber,
} from "./userFormUtils";
import { StreetAddressPinpointModal } from "./StreetAddressPinpointModal";
import { ZAMBOANGA_CITY_BARANGAYS } from "./zamboangaBarangays";
import { checkEmployeeDuplicates } from "../../services/users/userService";
import { getMissingStaffProfileFields, isStaffRole } from "../../lib/users/staffProfilePolicy";
import type { Hub } from "../../services/hubs/hubService";
import type { PageKey, SidebarRole } from "../common/sidebar/sidebarNavigation";
import {
  getAssignableCategoriesForRole,
  getDefaultModulesForRole,
  normalizeAllowedModulesForSave,
} from "../../lib/users/modulePermissions";
import { UserModulePermissionsSection } from "./UserModulePermissionsSection";

type UserWithExtensions = AppUser &
  Partial<{
    contact: string;
    mkbRiderId: string;
    shift: Shift;
    faceImage: string | null;
    faceDescriptor: number[] | null;
    province: string;
    city: string;
    barangay: string;
    zipCode: string;
    streetAddress: string;
    emergencyContactName: string;
    emergencyContactPhone: string;
    employmentType: string;
    dateOfHire: string;
    vehicleType: string;
    vehiclePlateNumber: string;
    notes: string;
  }>;

interface UserFormProps {
  user?: AppUser | null;
  defaultRole?: EditableRole;
  zones: Zone[];
  hubs: Hub[];
  onClose: () => void;
  onSaved?: (
    user: AppUser & {
      contact?: string;
      mkbRiderId?: string;
      shift?: Shift;
      faceImage?: string | null;
      faceDescriptor?: number[] | null;
      tempPassword?: string;
      province?: string;
      city?: string;
      barangay?: string;
      zipCode?: string;
      streetAddress?: string;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
      employmentType?: string;
      dateOfHire?: string;
      vehicleType?: string;
      vehiclePlateNumber?: string;
      notes?: string;
      allowedModules?: PageKey[] | null;
    },
    mode: "create" | "edit",
  ) => void;
}

const ROLES: {
  value: EditableRole;
  label: string;
}[] = [
  { value: "admin", label: "Admin" },
  { value: "hr", label: "HR" },
  { value: "rider", label: "Rider" },
  { value: "payroll", label: "Payroll" },
];

const EMPTY_FORM: FormState = {
  firstName: "",
  middleName: "",
  lastName: "",
  email: "",
  contact: "",
  tempPassword: "",
  role: "admin",
  status: "active",
  mkbRiderId: "",
  hubId: "",
  zoneId: "",
  hubAccessScope: "global",
  hubIds: [],
  allowedModules: getDefaultModulesForRole("admin"),
  shift: "",
  faceImage: null,
  faceDescriptor: null,
  province: "Zamboanga del Sur",
  city: "Zamboanga City",
  barangay: "",
  zipCode: "",
  streetAddress: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  employmentType: "",
  dateOfHire: "",
  vehicleType: "",
  vehiclePlateNumber: "",
  notes: "",
};

export function UserForm({ user, defaultRole, zones, hubs, onClose, onSaved }: UserFormProps) {
  const { session } = useAuth();
  const { selectedHubId, canSelectAll } = useHub();
  const currentUserRole = session?.role;
  const mode: "create" | "edit" = user ? "edit" : "create";

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pinpointModalOpen, setPinpointModalOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [activeStep, setActiveStep] = useState<1 | 2>(1);
  const [showStaffOptionalProfile, setShowStaffOptionalProfile] = useState(false);
  const [pendingSavedUser, setPendingSavedUser] = useState<Parameters<NonNullable<UserFormProps["onSaved"]>>[0] | null>(null);
  const [processingBiometrics, setProcessingBiometrics] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const initialFormRef = useRef<FormState | null>(null);
  const activeAuthorizedHubs = useMemo(() => hubs.filter((hub) => hub.active), [hubs]);
  const activeAuthorizedHubIds = useMemo(
    () => activeAuthorizedHubs.map((hub) => hub.id),
    [activeAuthorizedHubs],
  );

  const fieldRefs = useRef<
    Partial<Record<keyof FormState, HTMLElement | null>>
  >({});

  useEffect(() => {
    if (user) {
      const safeRole: EditableRole =
        currentUserRole === "hr"
          ? "rider"
          : user.role === "admin" ||
              user.role === "hr" ||
              user.role === "rider" ||
              user.role === "payroll"
            ? (user.role as EditableRole)
            : "admin";

      const faceImg =
        (user as UserWithExtensions).faceImage ?? user.avatar ?? null;
      const faceDesc = (user as UserWithExtensions).faceDescriptor ?? null;

      const nameParts = (user.name || "").trim().split(/\s+/);
      let fName = "";
      let mName = "";
      let lName = "";
      if (nameParts.length === 1) {
        fName = nameParts[0];
      } else if (nameParts.length === 2) {
        fName = nameParts[0];
        lName = nameParts[1];
      } else if (nameParts.length >= 3) {
        fName = nameParts[0];
        mName = nameParts[1];
        lName = nameParts.slice(2).join(" ");
      }

      const initialForm: FormState = {
        firstName: fName,
        middleName: mName,
        lastName: lName,
        email: user.email,
        contact: (user as UserWithExtensions).contact ?? "",
        tempPassword: "",
        role: safeRole,
        status: user.status,
        mkbRiderId: (user as UserWithExtensions).mkbRiderId ?? "",
        hubId: resolveInitialRiderHubId({
          existingHubId: user.hubId,
          selectedWorkspaceHubId: selectedHubId,
          canSelectAll,
          activeAuthorizedHubIds,
        }),
        zoneId: user.zoneId ?? "",
        hubAccessScope: user.hubAccessScope ?? "assigned",
        hubIds: user.authorizedHubIds ?? [],
        allowedModules: safeRole === "rider" ? [] : (user.allowedModules ?? getDefaultModulesForRole(safeRole as SidebarRole)),
        shift: (user as UserWithExtensions).shift ?? "",
        faceImage: faceImg,
        faceDescriptor: faceDesc,
        province: safeRole === "rider" ? ((user as UserWithExtensions).province || "Zamboanga del Sur") : ((user as UserWithExtensions).province || ""),
        city: safeRole === "rider" ? ((user as UserWithExtensions).city || "Zamboanga City") : ((user as UserWithExtensions).city || ""),
        barangay: (user as UserWithExtensions).barangay || "",
        zipCode: (user as UserWithExtensions).zipCode || "",
        streetAddress: (user as UserWithExtensions).streetAddress || "",
        emergencyContactName: (user as UserWithExtensions).emergencyContactName ?? "",
        emergencyContactPhone: (user as UserWithExtensions).emergencyContactPhone ?? "",
        employmentType: (user as UserWithExtensions).employmentType ?? "",
        dateOfHire: (user as UserWithExtensions).dateOfHire ?? "",
        vehicleType: (user as UserWithExtensions).vehicleType ?? "",
        vehiclePlateNumber: (user as UserWithExtensions).vehiclePlateNumber ?? "",
        notes: (user as UserWithExtensions).notes ?? "",
      };
      initialFormRef.current = initialForm;
      setForm(initialForm);
      setShowStaffOptionalProfile(
        safeRole !== "rider" && Boolean(
          initialForm.province ||
          initialForm.city ||
          initialForm.barangay ||
          initialForm.zipCode ||
          initialForm.streetAddress ||
          initialForm.emergencyContactName ||
          initialForm.emergencyContactPhone,
        ),
      );

      // Auto-compile descriptor in background if missing for a rider
      if (
        safeRole === "rider" &&
        faceImg &&
        !faceDesc &&
        !faceImg.includes("dicebear") &&
        !faceImg.endsWith(".svg")
      ) {
        console.log(
          "[Admin UserForm] Auto-compiling missing descriptor for user:",
          user.name,
        );
        (async () => {
          try {
            const active = await ensureScriptsLoaded();
            if (active) {
              await loadFaceModels();
              const desc = await getDescriptorFromUrl(faceImg);
              if (desc) {
                console.log(
                  "[Admin UserForm] Auto-compiled descriptor successfully in background.",
                );
                setForm((f) => ({ ...f, faceDescriptor: Array.from(desc) }));
              }
            }
          } catch (err) {
            console.warn(
              "[Admin UserForm] Background descriptor compilation failed:",
              err,
            );
          }
        })();
      }
    } else {
      const initialRole: EditableRole = currentUserRole === "hr" ? "rider" : (defaultRole ?? "admin");
      const initialForm: FormState = {
        ...EMPTY_FORM,
        role: initialRole,
        hubAccessScope: currentUserRole === "hr" ? "assigned" : (initialRole === "rider" ? "assigned" : "global"),
        allowedModules: initialRole === "rider" ? [] : getDefaultModulesForRole(initialRole as SidebarRole),
        province: initialRole === "rider" ? "Zamboanga del Sur" : "",
        city: initialRole === "rider" ? "Zamboanga City" : "",
        hubId: resolveInitialRiderHubId({
          selectedWorkspaceHubId: selectedHubId,
          canSelectAll,
          activeAuthorizedHubIds,
        }),
      };
      initialFormRef.current = initialForm;
      setForm(initialForm);
      setShowStaffOptionalProfile(false);
    }
    setErrors({});
    setShowSummary(false);
    setShowPassword(false);
    setReviewOpen(false);
    setActiveStep(1);
    setPendingSavedUser(null);
    setSubmitting(false);
  }, [activeAuthorizedHubIds, canSelectAll, currentUserRole, defaultRole, selectedHubId, user]);

  const isRider = form.role === "rider";
  const canConfigureModules = Boolean(session?.isMainAdmin) && !isRider;
  const hasStepper = canConfigureModules;
  const isTargetMainAdmin = mode === "edit" && Boolean(user?.isMainAdmin);
  const requiresModuleReview = canConfigureModules && !isTargetMainAdmin;
  const riderHubLocked = !canSelectAll;

  useEffect(() => {
    if (!canConfigureModules) {
      setActiveStep(1);
    }
  }, [canConfigureModules]);

  useEffect(() => {
    if (!isRider) return;
    let active = true;
    void ensureScriptsLoaded()
      .then((scriptsReady) => {
        if (!active || !scriptsReady) return;
        return loadFaceModels();
      })
      .catch((err) => {
        console.warn("[Admin UserForm] Background face model preload failed:", err);
      });
    return () => {
      active = false;
    };
  }, [isRider]);
  const riderZones = useMemo(
    () => filterZonesForRiderHub(zones, form.hubId, form.zoneId),
    [form.hubId, form.zoneId, zones],
  );
  const missingStaffFields = useMemo(
    () => isStaffRole(form.role)
      ? getMissingStaffProfileFields({
          contact: form.contact,
          employmentType: form.employmentType,
          dateOfHire: form.dateOfHire,
        })
      : [],
    [form.contact, form.dateOfHire, form.employmentType, form.role],
  );



  const cities = useMemo(() => {
    if (!form.province) return [];
    return PHILIPPINES_LOCATIONS[form.province] || [];
  }, [form.province]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => {
      const next = { ...f, [key]: value };
      if (key === "province") {
        const nextCities = PHILIPPINES_LOCATIONS[value as string] || [];
        next.city = nextCities.includes("Zamboanga City")
          ? "Zamboanga City"
          : nextCities[0] || "";
      }
      if (key === "role") {
        const nextRole = value as EditableRole;
        if (nextRole === "rider" && f.employmentType === "contractual" && mode === "create") {
          next.employmentType = "";
        }
        if (nextRole === "rider") {
          next.allowedModules = [];
          if (!f.province) next.province = "Zamboanga del Sur";
          if (!f.city) next.city = "Zamboanga City";
        } else if (mode === "create") {
          next.allowedModules = getDefaultModulesForRole(nextRole as SidebarRole);
          if (f.role === "rider" && f.province === "Zamboanga del Sur" && !f.barangay && !f.streetAddress) {
            next.province = "";
            next.city = "";
          }
        } else {
          const ceiling = new Set(getDefaultModulesForRole(nextRole as SidebarRole));
          const clamped = f.allowedModules.filter((m) => ceiling.has(m));
          next.allowedModules = clamped.length > 0 ? clamped : getDefaultModulesForRole(nextRole as SidebarRole);
        }
      }
      return next;
    });

    if (errors[key]) {
      setErrors((e) => ({ ...e, [key]: undefined }));
    }
  };

  const setRiderHub = (hubId: string) => {
    setForm((current) => ({
      ...current,
      hubId,
      zoneId: current.zoneId && zones.some(
        (zone) => zone.id === current.zoneId && zone.hubId === hubId,
      ) ? current.zoneId : "",
    }));
    setErrors((current) => ({ ...current, hubId: undefined, zoneId: undefined }));
  };

  const clearFaceEnrollment = (errorMessage?: string) => {
    setField("faceImage", null);
    setField("faceDescriptor", null);
    if (errorMessage !== undefined) {
      setErrors((prev) => ({ ...prev, faceImage: errorMessage }));
    }
  };

  const verifyAndApplyFaceEnrollment = async (compressedImage: string, descriptor: number[]) => {
    const existingRiderId =
      mode === "edit"
        ? (user as unknown as { rider_id?: string; riderId?: string })?.rider_id ||
          (user as unknown as { riderId?: string })?.riderId
        : undefined;
    const dupCheck = await checkEmployeeDuplicates({
      faceDescriptor: descriptor,
      excludeRiderId: existingRiderId,
    });

    if (dupCheck.hasDuplicate && dupCheck.duplicateField === "face_descriptor") {
      const msg = dupCheck.message || "This face is already registered to another employee.";
      pushToast({
        title: "Duplicate Face Biometric Blocked",
        description: msg,
        tone: "error",
      });
      clearFaceEnrollment(msg);
      return false;
    }

    setField("faceImage", compressedImage);
    setField("faceDescriptor", descriptor);
    setErrors((prev) => ({ ...prev, faceImage: undefined }));
    return true;
  };

  const isFaceEnrollmentVerified = Boolean(
    form.faceImage && (mode === "edit" || isValidFaceDescriptor(form.faceDescriptor)),
  );

  const commitSave = async (
    saved: Parameters<NonNullable<UserFormProps["onSaved"]>>[0],
  ) => {
    setSubmitting(true);
    try {
      await onSaved?.(saved, mode);
      pushToast({
        title: mode === "create" ? "User created successfully" : "User updated",
        description:
          mode === "create"
            ? `${saved.name} (${ROLES.find((r) => r.value === saved.role)?.label ?? saved.role})`
            : saved.name,
        tone: "success",
      });
      setReviewOpen(false);
      setPendingSavedUser(null);
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Try again.";
      console.error(err);
      pushToast({
        title:
          mode === "create" ? "Failed to create user" : "Failed to update user",
        description: message,
        tone: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleNextStep = () => {
    const v = validate(form, mode, mode === "edit" ? initialFormRef.current ?? undefined : undefined);
    setErrors(v);
    if (Object.keys(v).length > 0) {
      setShowSummary(true);
      const firstKey = Object.keys(v)[0] as keyof FormState;
      const el = fieldRefs.current[firstKey];
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
      return;
    }
    setShowSummary(false);
    setActiveStep(2);
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0 });
    }
  };

  const handleSubmit = async () => {
    const v = validate(form, mode, mode === "edit" ? initialFormRef.current ?? undefined : undefined);
    if (requiresModuleReview && form.allowedModules.length === 0) {
      v.allowedModules = "Select at least one system module.";
    }
    setErrors(v);
    if (Object.keys(v).length > 0) {
      const hasStep1Error = hasStepper && Object.keys(v).some((k) => k !== "allowedModules");
      if (hasStep1Error && activeStep !== 1) {
        setActiveStep(1);
      }
      setShowSummary(true);
      const firstKey = Object.keys(v)[0] as keyof FormState;
      const el = fieldRefs.current[firstKey];
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
      return;
    }
    setShowSummary(false);
    setSubmitting(true);
    try {
      // Perform pre-submission database duplicate check (Rider ID, email, plate number, contact, face biometric)
      const existingRiderId = mode === "edit" ? (user as unknown as { rider_id?: string; riderId?: string })?.rider_id || (user as unknown as { riderId?: string })?.riderId : undefined;
      const dupCheck = await checkEmployeeDuplicates({
        mkbRiderId: form.role === "rider" ? form.mkbRiderId : undefined,
        email: form.email,
        vehiclePlateNumber: form.role === "rider" ? form.vehiclePlateNumber : undefined,
        contact: form.contact,
        faceDescriptor: form.role === "rider" ? form.faceDescriptor : undefined,
        excludeUserId: mode === "edit" ? user?.id : undefined,
        excludeRiderId: existingRiderId,
      });

      if (dupCheck.hasDuplicate) {
        if (hasStepper && activeStep !== 1) {
          setActiveStep(1);
        }
        if (dupCheck.duplicateField === "mkb_id") setErrors(prev => ({ ...prev, mkbRiderId: dupCheck.message }));
        else if (dupCheck.duplicateField === "email") setErrors(prev => ({ ...prev, email: dupCheck.message }));
        else if (dupCheck.duplicateField === "vehicle_plate_number") setErrors(prev => ({ ...prev, vehiclePlateNumber: dupCheck.message }));
        else if (dupCheck.duplicateField === "contact") setErrors(prev => ({ ...prev, contact: dupCheck.message }));
        else if (dupCheck.duplicateField === "face_descriptor") setErrors(prev => ({ ...prev, faceImage: dupCheck.message }));

        pushToast({
          title: "Duplicate Registration Blocked",
          description: dupCheck.message || "An employee record with matching details or face already exists.",
          tone: "error",
        });
        setSubmitting(false);
        return;
      }

      const fullName =
        `${form.firstName.trim()} ${form.middleName.trim() ? form.middleName.trim() + " " : ""}${form.lastName.trim()}`.trim();
      const saved: Parameters<NonNullable<UserFormProps["onSaved"]>>[0] = {
        id: user?.id ?? `u-${Date.now()}`,
        name: fullName,
        email: form.email.trim(),
        avatar:
          form.faceImage ??
          user?.avatar ??
          `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(fullName || "new")}&backgroundColor=fff1e0`,
        role: form.role as UserRole,
        zoneId: form.role === "rider" ? form.zoneId || null : null,
        hubId: form.role === "rider" ? form.hubId || null : null,
        hubAccessScope: form.role === "rider" ? "assigned" : form.hubAccessScope,
        authorizedHubIds: form.role === "rider" ? [] : form.hubIds,
        allowedModules: requiresModuleReview
          ? normalizeAllowedModulesForSave(form.role as SidebarRole, form.allowedModules)
          : undefined,
        status: form.status,
        employmentStatus: user?.employmentStatus ?? 'active',
        lastLogin: user?.lastLogin ?? 0,
        contact: form.contact,
        mkbRiderId: form.role === "rider" ? form.mkbRiderId : "",
        shift: form.role === "rider" ? form.shift : "",
        faceImage: form.role === "rider" ? form.faceImage : null,
        faceDescriptor: form.role === "rider" ? form.faceDescriptor : null,
        tempPassword: form.tempPassword,
        province: form.province.trim(),
        city: form.city.trim(),
        barangay: form.barangay.trim(),
        zipCode: form.zipCode.trim(),
        streetAddress: form.streetAddress.trim(),
        emergencyContactName: form.emergencyContactName.trim(),
        emergencyContactPhone: form.emergencyContactPhone.trim(),
        employmentType: form.employmentType,
        dateOfHire: form.dateOfHire,
        vehicleType: form.role === "rider" ? form.vehicleType : "",
        vehiclePlateNumber: form.role === "rider" ? form.vehiclePlateNumber.trim() : "",
        notes: form.notes.trim(),
      };

      if (requiresModuleReview) {
        setPendingSavedUser(saved);
        setReviewOpen(true);
        setSubmitting(false);
        return;
      }

      setSubmitting(false);
      await commitSave(saved);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Try again.";
      console.error(err);
      pushToast({
        title:
          mode === "create" ? "Failed to create user" : "Failed to update user",
        description: message,
        tone: "error",
      });
      setSubmitting(false);
    }
  };

  const errorList = useMemo(
    () =>
      Object.entries(errors).filter(([, v]) => !!v) as [
        keyof FormState,
        string,
      ][],
    [errors],
  );

  return (
    <div className="flex flex-col min-h-screen bg-panel-bg text-foreground font-[Geist,sans-serif]">
      {/* Top sticky action header */}
      <div className="sticky top-16 z-40 border-b border-border bg-panel-bg/95 backdrop-blur-md">
        <div className="flex flex-col items-stretch justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="p-2 -ml-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-border/50 transition shrink-0 cursor-pointer"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-wrap-safe text-base font-bold leading-tight tracking-tight text-foreground sm:text-lg">
                {mode === "edit"
                  ? `Edit User: ${form.firstName} ${form.lastName}`
                  : "Add New User"}
              </h1>
              <p className="text-xs text-muted-foreground hidden sm:block">
                {mode === "edit"
                  ? "Modify user profile, system access roles, and assignments."
                  : "Register a new account and configure settings."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 sm:w-auto">
            {hasStepper && activeStep === 2 && (
              <button
                type="button"
                onClick={() => setActiveStep(1)}
                disabled={submitting}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-border bg-white px-3.5 text-sm font-medium text-foreground transition hover:border-primary/30 disabled:opacity-50 sm:h-9 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-10 rounded-md border border-border bg-white px-4 text-sm font-medium text-foreground transition hover:border-primary/30 disabled:opacity-50 sm:h-9 cursor-pointer"
            >
              Cancel
            </button>
            {hasStepper && activeStep === 1 ? (
              mode === "edit" ? (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveStep(2)}
                    disabled={submitting}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-primary/40 bg-accent/60 px-3.5 text-sm font-semibold text-accent-foreground transition hover:border-primary/60 disabled:opacity-50 sm:h-9 cursor-pointer"
                  >
                    Next: Module Access
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={submitting}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-3 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-hover active:bg-primary-hover focus:ring-2 focus:ring-primary/25 disabled:opacity-70 sm:h-9 sm:px-5 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    {submitting ? "Saving…" : "Save Changes"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleNextStep}
                  disabled={submitting}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-hover active:bg-primary-hover focus:ring-2 focus:ring-primary/25 disabled:opacity-70 sm:h-9 sm:px-5 cursor-pointer"
                >
                  Next: Module Access
                  <ArrowRight className="w-4 h-4" />
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-3 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-hover active:bg-primary-hover focus:ring-2 focus:ring-primary/25 disabled:opacity-70 sm:h-9 sm:px-5 cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting
                  ? "Saving…"
                  : mode === "edit"
                    ? "Save Changes"
                    : "Create User"}
              </button>
            )}
          </div>
        </div>

        {hasStepper && (
          <nav
            aria-label="User setup steps"
            className="flex flex-wrap items-center gap-2 border-t border-border/70 bg-white/80 px-4 py-2 md:px-6"
          >
            <button
              type="button"
              disabled={submitting}
              onClick={() => setActiveStep(1)}
              aria-current={activeStep === 1 ? "step" : undefined}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                activeStep === 1
                  ? "border-primary/40 bg-accent text-accent-foreground shadow-2xs"
                  : "border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:border-emerald-300"
              }`}
            >
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                  activeStep === 1
                    ? "bg-primary text-white"
                    : "bg-emerald-600 text-white"
                }`}
              >
                {activeStep === 1 ? "1" : "✓"}
              </span>
              <span>Account Details</span>
            </button>

            <span className="text-xs text-muted-foreground" aria-hidden="true">→</span>

            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                if (activeStep === 2) return;
                if (mode === "edit") {
                  setShowSummary(false);
                  setActiveStep(2);
                } else {
                  handleNextStep();
                }
              }}
              aria-current={activeStep === 2 ? "step" : undefined}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                activeStep === 2
                  ? "border-primary/40 bg-accent text-accent-foreground shadow-2xs"
                  : "border-border bg-white text-muted-foreground hover:border-primary/30 hover:text-foreground"
              }`}
            >
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                  activeStep === 2
                    ? "bg-primary text-white"
                    : "bg-panel-bg border border-border text-muted-foreground"
                }`}
              >
                2
              </span>
              <span>Module Access &amp; Live Preview</span>
              <span className="rounded-full border border-border bg-white px-1.5 py-0.2 font-mono text-[10px] text-muted-foreground tabular-nums">
                {form.allowedModules.length}/{getDefaultModulesForRole(form.role as SidebarRole).length}
              </span>
            </button>
          </nav>
        )}
      </div>

      {/* Main Spacious Content */}
      <div className="dashboard-page flex-1 space-y-6">
        {(!hasStepper || activeStep === 1) && (
          <>
            <p className="text-xs font-medium text-muted-foreground">
              Required fields are marked with <span className="font-bold text-red-600">*</span>.
            </p>
            {mode === "edit" && missingStaffFields.length > 0 && (
              <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4" role="status">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="text-sm font-semibold text-amber-900">Profile incomplete</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-amber-800">
                    Missing: {missingStaffFields.join(", ")}. You may save unrelated valid changes now and complete these details when verified information is available.
                  </p>
                </div>
              </div>
            )}
            {showSummary && errorList.length > 0 && (
              <div className="rounded-xl border border-primary/30 bg-accent p-4 flex items-start gap-3 shadow-sm">
                <AlertTriangle className="w-5 h-5 text-accent-foreground shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-accent-foreground mb-1">
                    Please fix {errorList.length} issue
                    {errorList.length === 1 ? "" : "s"} before saving:
                  </div>
                  <ul className="list-disc list-inside text-xs text-muted-foreground space-y-1">
                    {errorList.map(([k, v]) => (
                      <li key={k}>{v}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* LEFT AREA: Details (2/3 width) */}
            <div className="space-y-6 lg:col-span-2">
              {/* CARD 1: Account Info */}
              <div id="personal" className="bg-white rounded-xl border border-border p-5 md:p-6 shadow-sm space-y-5">
                <div className="text-sm font-bold text-accent-foreground uppercase tracking-wider border-b border-border pb-2">
                  Personal Information
                </div>

                {/* Name Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 lg:gap-5">
                  <Field
                    label="First Name"
                    required
                    error={errors.firstName}
                    innerRef={(el) => (fieldRefs.current.firstName = el)}
                  >
                    <input
                      value={form.firstName}
                      onChange={(e) => setField("firstName", e.target.value)}
                      placeholder="e.g. Juan"
                      className="ar-input"
                      disabled={submitting}
                    />
                  </Field>
                  <Field
                    label="Middle Name (Opt)"
                    error={errors.middleName}
                    innerRef={(el) => (fieldRefs.current.middleName = el)}
                  >
                    <input
                      value={form.middleName}
                      onChange={(e) => setField("middleName", e.target.value)}
                      placeholder="e.g. Santos"
                      className="ar-input"
                      disabled={submitting}
                    />
                  </Field>
                  <Field
                    label="Last Name"
                    required
                    error={errors.lastName}
                    innerRef={(el) => (fieldRefs.current.lastName = el)}
                  >
                    <input
                      value={form.lastName}
                      onChange={(e) => setField("lastName", e.target.value)}
                      placeholder="e.g. dela Cruz"
                      className="ar-input"
                      disabled={submitting}
                    />
                  </Field>
                </div>

                {/* Contact & Email */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 lg:gap-5">
                <Field
                  label="Email Address"
                  required
                  error={errors.email}
                  innerRef={(el) => (fieldRefs.current.email = el)}
                >
                  <input
                    value={form.email}
                    onChange={(e) => setField("email", e.target.value)}
                    placeholder={isRider ? "name@example.com" : "name@gmail.com"}
                    className="ar-input"
                    autoComplete="off"
                    readOnly={mode === "edit" && !isRider}
                    disabled={submitting}
                    aria-describedby={mode === "edit" && !isRider ? "staff-email-edit-help" : undefined}
                  />
                  {mode === "edit" && !isRider && (
                    <p id="staff-email-edit-help" className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      Staff login email changes require confirmation and must be requested by the account owner in Settings.
                    </p>
                  )}
                </Field>
                <Field
                  label="Contact Number"
                  required
                  error={errors.contact}
                  innerRef={(el) => (fieldRefs.current.contact = el)}
                >
                  <input
                    value={formatPhoneNumber(form.contact)}
                    onChange={(e) =>
                      setField(
                        "contact",
                        e.target.value.replace(/\D/g, "").slice(0, 11),
                      )
                    }
                    placeholder="09123456789"
                    inputMode="numeric"
                    className="ar-input font-mono"
                    disabled={submitting}
                  />
                </Field>
              </div>

              {/* Employment details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 lg:gap-5">
                <Field
                  label="Employment Type"
                  required
                  error={errors.employmentType}
                  innerRef={(el) => (fieldRefs.current.employmentType = el)}
                >
                  <select
                    value={form.employmentType}
                    onChange={(e) => setField("employmentType", e.target.value)}
                    className="ar-input"
                    disabled={submitting}
                  >
                    <option value="">Select Type</option>
                    <option value="full-time">Full-time</option>
                    <option value="part-time">Part-time</option>
                    {form.role !== "rider" ? (
                      <option value="contractual">Contractual</option>
                    ) : (
                      form.employmentType === "contractual" && (
                        <option value="contractual">Contractual (Legacy)</option>
                      )
                    )}
                  </select>
                </Field>
                <Field
                  label="Date of Hire / Start Date"
                  required
                  error={errors.dateOfHire}
                  innerRef={(el) => (fieldRefs.current.dateOfHire = el)}
                >
                  <input
                    type="date"
                    value={form.dateOfHire}
                    onChange={(e) => setField("dateOfHire", e.target.value)}
                    className="ar-input text-foreground uppercase text-xs"
                    disabled={submitting}
                  />
                </Field>
              </div>
            </div>

            {/* CARD 2: Home Address (Only for Rider) */}
            {isRider && (
              <>
                <div id="address" className="bg-white rounded-xl border border-border p-5 md:p-6 shadow-sm space-y-5">
                  <div className="text-sm font-bold text-accent-foreground uppercase tracking-wider border-b border-border pb-2">
                    Address Details (Locked to Philippines)
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field
                      label="Province"
                      required
                      error={errors.province}
                      innerRef={(el) => (fieldRefs.current.province = el)}
                    >
                      <select
                        value={form.province}
                        onChange={(e) => setField("province", e.target.value)}
                        className="ar-input"
                        disabled={submitting}
                      >
                        <option value="">Select Province</option>
                        {PROVINCES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </Field>

                    <Field
                      label="City / Municipality"
                      required
                      error={errors.city}
                      innerRef={(el) => (fieldRefs.current.city = el)}
                    >
                      <select
                        value={form.city}
                        onChange={(e) => setField("city", e.target.value)}
                        className="ar-input"
                        disabled={submitting || !form.province}
                      >
                        <option value="">Select City</option>
                        {cities.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <Field
                        label="Barangay"
                        required
                        error={errors.barangay}
                        innerRef={(el) => (fieldRefs.current.barangay = el)}
                      >
                        {form.city === "Zamboanga City" || !form.city ? (
                          <select
                            value={form.barangay}
                            onChange={(e) => setField("barangay", e.target.value)}
                            className="ar-input"
                            disabled={submitting}
                          >
                            <option value="">Select Barangay</option>
                            {ZAMBOANGA_CITY_BARANGAYS.map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            value={form.barangay}
                            onChange={(e) => setField("barangay", e.target.value)}
                            placeholder="e.g. Santa Maria"
                            className="ar-input"
                            disabled={submitting}
                          />
                        )}
                      </Field>
                    </div>
                    <div>
                      <Field
                        label="Zip Code"
                        required
                        error={errors.zipCode}
                        innerRef={(el) => (fieldRefs.current.zipCode = el)}
                      >
                        <input
                          value={form.zipCode}
                          onChange={(e) =>
                            setField(
                              "zipCode",
                              e.target.value.replace(/\D/g, "").slice(0, 4),
                            )
                          }
                          placeholder="e.g. 7000"
                          inputMode="numeric"
                          className="ar-input font-mono"
                          disabled={submitting}
                        />
                      </Field>
                    </div>
                  </div>

                  <Field
                    label="Street Address"
                    required
                    error={errors.streetAddress}
                    innerRef={(el) => (fieldRefs.current.streetAddress = el)}
                  >
                    <div className="relative flex items-center">
                      <input
                        value={form.streetAddress}
                        onChange={(e) => setField("streetAddress", e.target.value)}
                        placeholder="House no., Block/Lot, Street name, subdivision..."
                        className="ar-input pr-32"
                        disabled={submitting}
                      />
                      <button
                        type="button"
                        onClick={() => setPinpointModalOpen(true)}
                        disabled={submitting}
                        className="absolute right-1.5 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 text-xs font-semibold transition cursor-pointer"
                        title="Pinpoint street address on map"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Pin on Map</span>
                      </button>
                    </div>
                  </Field>
                </div>

                {/* Emergency Contact */}
                <div id="emergency" className="bg-white rounded-xl border border-border p-5 md:p-6 shadow-sm space-y-5">
                  <div className="text-sm font-bold text-accent-foreground uppercase tracking-wider border-b border-border pb-2">
                    Emergency Contact Details (Required)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field
                      label="Emergency Contact Name"
                      required
                      error={errors.emergencyContactName}
                      innerRef={(el) => (fieldRefs.current.emergencyContactName = el)}
                    >
                      <input
                        value={form.emergencyContactName}
                        onChange={(e) => setField("emergencyContactName", e.target.value)}
                        placeholder="e.g. Maria dela Cruz"
                        className="ar-input"
                        disabled={submitting}
                      />
                    </Field>
                    <Field
                      label="Emergency Contact Number"
                      required
                      error={errors.emergencyContactPhone}
                      innerRef={(el) => (fieldRefs.current.emergencyContactPhone = el)}
                    >
                      <input
                        value={formatPhoneNumber(form.emergencyContactPhone)}
                        onChange={(e) =>
                          setField(
                            "emergencyContactPhone",
                            e.target.value.replace(/\D/g, "").slice(0, 11),
                          )
                        }
                        placeholder="09123456789"
                        inputMode="numeric"
                        className="ar-input font-mono"
                        disabled={submitting}
                      />
                    </Field>
                  </div>
                </div>
              </>
            )}

            {!isRider && (
              <div id="staff-optional-profile" className="bg-white rounded-xl border border-border shadow-sm overflow-hidden">
                <button
                  type="button"
                  aria-expanded={showStaffOptionalProfile}
                  onClick={() => setShowStaffOptionalProfile((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-panel-bg/60 transition cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-bold text-accent-foreground uppercase tracking-wider">
                      Address &amp; Emergency Contact (Optional)
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Add residential address and emergency contact details synced to the profile view.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary shrink-0">
                    {showStaffOptionalProfile ? "Hide" : "Expand"}
                    <ChevronDown className={`w-4 h-4 transition-transform ${showStaffOptionalProfile ? "rotate-180" : ""}`} />
                  </span>
                </button>

                {showStaffOptionalProfile && (
                  <div className="border-t border-border p-5 md:p-6 space-y-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label="Province">
                        <select
                          value={form.province}
                          onChange={(e) => setField("province", e.target.value)}
                          className="ar-input"
                          disabled={submitting}
                        >
                          <option value="">Select Province (Optional)</option>
                          {PROVINCES.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </Field>

                      <Field label="City / Municipality">
                        <select
                          value={form.city}
                          onChange={(e) => setField("city", e.target.value)}
                          className="ar-input"
                          disabled={submitting || !form.province}
                        >
                          <option value="">Select City (Optional)</option>
                          {cities.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="sm:col-span-2">
                        <Field label="Barangay">
                          {form.city === "Zamboanga City" ? (
                            <select
                              value={form.barangay}
                              onChange={(e) => setField("barangay", e.target.value)}
                              className="ar-input"
                              disabled={submitting}
                            >
                              <option value="">Select Barangay (Optional)</option>
                              {ZAMBOANGA_CITY_BARANGAYS.map((b) => (
                                <option key={b} value={b}>
                                  {b}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              value={form.barangay}
                              onChange={(e) => setField("barangay", e.target.value)}
                              placeholder="e.g. Santa Maria"
                              className="ar-input"
                              disabled={submitting}
                            />
                          )}
                        </Field>
                      </div>
                      <div>
                        <Field label="Zip Code">
                          <input
                            value={form.zipCode}
                            onChange={(e) =>
                              setField(
                                "zipCode",
                                e.target.value.replace(/\D/g, "").slice(0, 4),
                              )
                            }
                            placeholder="e.g. 7000"
                            inputMode="numeric"
                            className="ar-input font-mono"
                            disabled={submitting}
                          />
                        </Field>
                      </div>
                    </div>

                    <Field label="Street Address">
                      <input
                        value={form.streetAddress}
                        onChange={(e) => setField("streetAddress", e.target.value)}
                        placeholder="House no., Block/Lot, Street name..."
                        className="ar-input"
                        disabled={submitting}
                      />
                    </Field>

                    <div className="border-t border-border pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label="Emergency Contact Name">
                        <input
                          value={form.emergencyContactName}
                          onChange={(e) => setField("emergencyContactName", e.target.value)}
                          placeholder="e.g. Maria dela Cruz"
                          className="ar-input"
                          disabled={submitting}
                        />
                      </Field>
                      <Field label="Emergency Contact Number">
                        <input
                          value={formatPhoneNumber(form.emergencyContactPhone)}
                          onChange={(e) =>
                            setField(
                              "emergencyContactPhone",
                              e.target.value.replace(/\D/g, "").slice(0, 11),
                            )
                          }
                          placeholder="09123456789"
                          inputMode="numeric"
                          className="ar-input font-mono"
                          disabled={submitting}
                        />
                      </Field>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* CARD: Remarks & Notes */}
            <div id="notes" className="bg-white rounded-xl border border-border p-5 md:p-6 shadow-sm space-y-4">
              <div className="text-sm font-bold text-accent-foreground uppercase tracking-wider border-b border-border pb-2">
                HR Onboarding Notes / Remarks (Optional)
              </div>
              <Field
                label="Notes & Observations"
                error={errors.notes}
                innerRef={(el) => (fieldRefs.current.notes = el)}
              >
                <textarea
                  value={form.notes}
                  onChange={(e) => setField("notes", e.target.value)}
                  placeholder="Type any HR remarks, performance/onboarding metrics here..."
                  className="ar-textarea"
                  disabled={submitting}
                  rows={4}
                />
              </Field>
            </div>
          </div>

          {/* RIGHT AREA: Rider operations/scanning (1/3 width sidebar) */}
          {isRider && (
            <div className="space-y-6">
              {/* CARD 3: Face photo scanning */}
              <div id="face" className="bg-white rounded-xl border border-border p-5 md:p-6 shadow-sm space-y-4">
                <label htmlFor="face-registration-file" id="face-registration-label" className="block text-sm font-bold text-accent-foreground uppercase tracking-wider border-b border-border pb-2">
                  Face Registration <span className="text-red-600" aria-hidden="true">*</span><span className="sr-only"> required</span>
                </label>

                <div role="group" aria-labelledby="face-registration-label" aria-describedby={errors.faceImage ? "face-registration-error" : undefined} aria-invalid={Boolean(errors.faceImage)} className="flex flex-col items-center justify-center p-4 bg-panel-bg rounded-xl border border-border relative">
                  <img
                    src={
                      form.faceImage ??
                      user?.avatar ??
                      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                        `${form.firstName} ${form.lastName}`.trim() || "new",
                      )}&backgroundColor=fff1e0`
                    }
                    alt="Rider Portrait"
                    className="w-28 h-28 rounded-full border-2 border-white ring-4 ring-primary/15 object-cover shadow-md mb-4 bg-white"
                  />

                  <div className="flex items-center gap-2 w-full">
                    <input
                      id="face-registration-file"
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file || processingBiometrics) return;
                        e.target.value = "";
                        setProcessingBiometrics(true);
                        biometricPreloadPriority.requestForeground();

                        const reader = new FileReader();
                        reader.onload = async () => {
                          const result = reader.result;
                          if (typeof result !== "string") {
                            biometricPreloadPriority.releaseForeground?.();
                            setProcessingBiometrics(false);
                            return;
                          }

                          await new Promise<void>((resolve) => {
                            window.setTimeout(resolve, 50);
                          });

                          try {
                            const compressed = await compressBase64Image(result);
                            const active = await ensureScriptsLoaded();
                            if (!active) {
                              const msg = "Face recognition engine is unavailable. Please check your connection and try again.";
                              pushToast({
                                title: "Biometric Engine Unavailable",
                                description: msg,
                                tone: "error",
                              });
                              clearFaceEnrollment(msg);
                              return;
                            }

                            await loadFaceModels();
                            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                              const el = new Image();
                              el.onload = () => resolve(el);
                              el.onerror = () => reject(new Error("Failed to decode uploaded image."));
                              el.src = compressed;
                            });

                            const extraction = await extractEnrollmentFaceDescriptor(img);
                            if (extraction.status === "multiple_faces") {
                              const msg = "Multiple faces found. Please upload a clear solo 2x2 front-facing photo.";
                              pushToast({
                                title: "Multiple Faces Detected",
                                description: msg,
                                tone: "error",
                              });
                              clearFaceEnrollment(msg);
                              return;
                            }

                            if (extraction.status !== "ok" || !extraction.descriptor) {
                              const msg = "No face detected. Please upload a clear 2x2 front-facing photo.";
                              pushToast({
                                title: "Invalid Face Photo",
                                description: msg,
                                tone: "warning",
                              });
                              clearFaceEnrollment(msg);
                              return;
                            }

                            const descriptorArray = Array.from(extraction.descriptor);
                            const applied = await verifyAndApplyFaceEnrollment(compressed, descriptorArray);
                            if (applied) {
                              console.log("[Admin UserForm] Face descriptor extracted & verified from upload.");
                            }
                          } catch (err) {
                            console.error("[Admin UserForm] Extraction failed:", err);
                            const msg = "No face detected or image could not be processed. Please try another photo.";
                            pushToast({
                              title: "Face Processing Failed",
                              description: msg,
                              tone: "error",
                            });
                            clearFaceEnrollment(msg);
                          } finally {
                            biometricPreloadPriority.releaseForeground?.();
                            setProcessingBiometrics(false);
                          }
                        };
                        reader.onerror = () => {
                          biometricPreloadPriority.releaseForeground?.();
                          setProcessingBiometrics(false);
                          pushToast({
                            title: "Upload Failed",
                            description: "Could not read the selected image file.",
                            tone: "error",
                          });
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={submitting || processingBiometrics}
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-md bg-white border border-border text-xs text-foreground hover:border-primary/30 hover:text-primary transition cursor-pointer font-semibold shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Upload className="w-3.5 h-3.5" /> Upload
                    </button>
                    <button
                      type="button"
                      disabled={submitting || processingBiometrics}
                      onClick={() => setCameraOpen(true)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-md bg-primary text-white text-xs hover:bg-primary-hover transition cursor-pointer font-semibold shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Camera className="w-3.5 h-3.5" /> Scan Face
                    </button>
                  </div>

                  {form.faceImage && (
                    <button
                      type="button"
                      disabled={submitting || processingBiometrics}
                      onClick={() => clearFaceEnrollment()}
                      className="mt-3 inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-red-600 transition cursor-pointer font-medium disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove Face
                      Registration
                    </button>
                  )}
                </div>

                {/* Status bar */}
                <div ref={(el) => (fieldRefs.current.faceImage = el)}>
                  <div
                    className={`rounded-lg border px-3 py-2.5 flex items-center justify-between transition ${
                      errors.faceImage
                        ? "border-red-200 bg-red-50/40"
                        : isFaceEnrollmentVerified
                          ? "border-emerald-200 bg-emerald-50/40"
                          : "border-border bg-panel-bg"
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs">
                      {isFaceEnrollmentVerified ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span className="font-bold text-emerald-700">
                            Face Verified &amp; Registered
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-4 h-4 text-primary shrink-0" />
                          <span className="text-muted-foreground">
                            Scan face to enroll rider.
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  {errors.faceImage && (
                    <div id="face-registration-error" role="alert" className="mt-1 text-[10px] text-red-600 font-medium">
                      {errors.faceImage}
                    </div>
                  )}
                </div>
              </div>

              {/* CARD 4: Operational Configs */}
              <div id="operations" className="bg-white rounded-xl border border-border p-5 md:p-6 shadow-sm space-y-4">
                <div className="text-sm font-bold text-accent-foreground uppercase tracking-wider border-b border-border pb-2">
                  Operational Settings
                </div>

                <Field
                  label="MKB Rider ID"
                  required
                  controlId="mkb-rider-id"
                  error={errors.mkbRiderId}
                  innerRef={(el) => (fieldRefs.current.mkbRiderId = el)}
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      id="mkb-rider-id"
                      value={form.mkbRiderId}
                      onChange={(e) =>
                        setField("mkbRiderId", e.target.value.toUpperCase())
                      }
                      placeholder="MKB-0000"
                      className="ar-input font-mono flex-1"
                      disabled={submitting}
                    />
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setField("mkbRiderId", generateMkbId())}
                      className="inline-flex items-center gap-1 px-2 h-9 rounded-md bg-white border border-border text-[10px] text-foreground hover:border-primary/30 hover:text-primary transition shrink-0 cursor-pointer font-semibold"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Generate
                    </button>
                  </div>
                </Field>

                <Field
                  label="Assigned Hub"
                  required
                  controlId="assigned-hub"
                  error={errors.hubId}
                  innerRef={(el) => (fieldRefs.current.hubId = el)}
                >
                  <select
                    id="assigned-hub"
                    value={form.hubId}
                    onChange={(event) => setRiderHub(event.target.value)}
                    className="ar-input"
                    disabled={submitting || riderHubLocked || mode === "edit"}
                  >
                    <option value="">Select a hub</option>
                    {activeAuthorizedHubs.map((hub) => (
                      <option key={hub.id} value={hub.id}>{hub.name}</option>
                    ))}
                  </select>
                  {riderHubLocked && form.hubId && (
                    <p className="mt-1.5 text-[10px] text-muted-foreground">
                      This Rider is locked to your assigned hub.
                    </p>
                  )}
                  {mode === "edit" && (
                    <p className="mt-1.5 text-[10px] text-muted-foreground">
                      Use Rider Assignments to transfer or temporarily deploy an existing Rider.
                    </p>
                  )}
                  {activeAuthorizedHubs.length === 0 && (
                    <p className="mt-1.5 text-[10px] text-muted-foreground">
                      No active authorized hubs are available.
                    </p>
                  )}
                </Field>

                <Field
                  label="Assigned Geofence Zone"
                  required
                  error={errors.zoneId}
                  innerRef={(el) => (fieldRefs.current.zoneId = el)}
                >
                  <select
                    value={form.zoneId}
                    onChange={(e) => setField("zoneId", e.target.value)}
                    className="ar-input"
                    disabled={submitting || !form.hubId || mode === "edit"}
                  >
                    <option value="">{form.hubId ? "Select a zone" : "Select a hub first"}</option>
                    {riderZones.map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.name}
                        </option>
                      ))}
                  </select>
                </Field>

                {/* Vehicle Type & Plate Details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <Field
                    label="Vehicle Type"
                    required
                    error={errors.vehicleType}
                    innerRef={(el) => (fieldRefs.current.vehicleType = el)}
                  >
                    <select
                      value={form.vehicleType}
                      onChange={(e) => setField("vehicleType", e.target.value)}
                      className="ar-input"
                      disabled={submitting}
                    >
                      <option value="">Select Type</option>
                      <option value="motorcycle">Motorcycle</option>
                      <option value="bicycle">Bicycle</option>
                      <option value="e-bike">E-Bike</option>
                    </select>
                  </Field>
                  <Field
                    label="Vehicle Plate Number"
                    required={form.vehicleType === 'motorcycle' || form.vehicleType === 'e-bike'}
                    error={errors.vehiclePlateNumber}
                    innerRef={(el) => (fieldRefs.current.vehiclePlateNumber = el)}
                  >
                    <input
                      value={form.vehiclePlateNumber}
                      onChange={(e) => setField("vehiclePlateNumber", e.target.value.toUpperCase())}
                      placeholder={form.vehicleType === 'bicycle' ? "N/A" : "e.g. ABC 1234"}
                      className="ar-input font-mono"
                      disabled={submitting || form.vehicleType === 'bicycle' || form.vehicleType === ''}
                    />
                  </Field>
                </div>
              </div>

              {/* CARD 5: System Access Roles */}
              <div className="bg-white rounded-xl border border-border p-5 md:p-6 shadow-sm space-y-4">
                <div className="text-sm font-bold text-accent-foreground uppercase tracking-wider border-b border-border pb-2">
                  Access &amp; Security
                </div>

                <div className="grid grid-cols-1 gap-4">
                  <Field label="Account Status" required>
                    <div className={`h-9 rounded-md border px-3 inline-flex items-center text-xs capitalize font-bold ${form.status === 'suspended' ? 'bg-red-50 border-red-500/40 text-red-700' : 'bg-emerald-50 border-emerald-500/40 text-emerald-700'}`}>{form.status}</div>
                    <p className="mt-1.5 text-[10px] text-muted-foreground">Use the employee list account action to restrict or restore Rider access, or suspend or reactivate staff access.</p>
                  </Field>

                  {currentUserRole !== "hr" && (
                    <Field
                      label="System Role"
                      required
                      error={errors.role}
                      innerRef={(el) => (fieldRefs.current.role = el)}
                    >
                      <select
                        value={form.role}
                        onChange={(e) =>
                          setField("role", e.target.value as EditableRole)
                        }
                        className="ar-input capitalize"
                        disabled={submitting}
                      >
                        {ROLES.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}

                  <Field
                    label={
                      mode === "edit"
                        ? "Password Changes"
                        : "Temporary Password"
                    }
                    error={errors.tempPassword}
                    required={mode === "create"}
                    controlId="employee-password"
                    innerRef={(el) => (fieldRefs.current.tempPassword = el)}
                    helper={
                      mode === "edit"
                        ? "Use Send Password Reset from the employee list. Passwords are never displayed here."
                        : "User will change this on first login."
                    }
                  >
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1">
                      <input
                        id="employee-password"
                          type={showPassword ? "text" : "password"}
                          value={form.tempPassword}
                          onChange={(e) =>
                            setField("tempPassword", e.target.value)
                          }
                          placeholder={mode === "edit" ? "Use Send Password Reset" : "Min. 8 characters"}
                          className="ar-input pr-9"
                          autoComplete="new-password"
                          disabled={submitting || mode === "edit"}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                      {mode === "create" && <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          const chars =
                            "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*";
                          let pass = "";
                          for (let i = 0; i < 12; i++) {
                            pass += chars.charAt(
                              Math.floor(Math.random() * chars.length),
                            );
                          }
                          setField("tempPassword", pass);
                          setShowPassword(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 h-9 rounded-md bg-white border border-border text-xs text-foreground hover:border-primary/30 hover:text-primary transition shrink-0 cursor-pointer font-semibold"
                      >
                        <Sparkles className="w-3.5 h-3.5" /> Generate
                      </button>}
                    </div>
                  </Field>
                </div>
              </div>
            </div>
          )}

          {/* RIGHT AREA: Staff (Admin / HR / Payroll) Role, Scope & Credentials */}
          {!isRider && (
            <div className="space-y-6">
              {/* CARD: Role & System Permissions */}
              <div id="staff-role-access" className="bg-white rounded-xl border border-border p-5 md:p-6 shadow-sm space-y-4">
                <div className="text-sm font-bold text-accent-foreground uppercase tracking-wider border-b border-border pb-2">
                  Role &amp; System Permissions
                </div>

                <div className="space-y-4">
                  {currentUserRole !== "hr" ? (
                    <Field
                      label="System Role"
                      required
                      error={errors.role}
                      innerRef={(el) => (fieldRefs.current.role = el)}
                    >
                      <select
                        value={form.role}
                        onChange={(e) =>
                          setField("role", e.target.value as EditableRole)
                        }
                        className="ar-input capitalize"
                        disabled={submitting}
                      >
                        {ROLES.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {form.role === "admin" && "Full administrative control and global hub operations."}
                        {form.role === "hr" && "Workforce registry, onboarding, and attendance oversight."}
                        {form.role === "payroll" && "Payroll calculation, compensation rates, and adjustments."}
                      </p>
                    </Field>
                  ) : (
                    <Field label="System Role">
                      <div className="h-9 rounded-md border border-border bg-panel-bg px-3 inline-flex items-center text-xs capitalize font-bold text-foreground">
                        {ROLES.find(r => r.value === form.role)?.label || form.role}
                      </div>
                    </Field>
                  )}

                  {currentUserRole === "admin" && isStaffRole(form.role) && (
                    <Field label="Hub access" required error={errors.hubIds} innerRef={(el) => (fieldRefs.current.hubIds = el)}>
                      <div className="space-y-3 rounded-lg border border-border bg-panel-bg p-3">
                        <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                          <input type="radio" checked={form.hubAccessScope === 'global'} onChange={() => setField('hubAccessScope', 'global')} disabled={submitting} />
                          Global access (All Hubs and any specific hub)
                        </label>
                        <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                          <input type="radio" checked={form.hubAccessScope === 'assigned'} onChange={() => setField('hubAccessScope', 'assigned')} disabled={submitting} />
                          Assigned hubs only
                        </label>
                        {form.hubAccessScope === 'assigned' && (
                          <div className="grid gap-2 border-t border-border pt-3">
                            {hubs.length === 0 ? <p className="text-xs text-muted-foreground">Create a hub before assigning local staff.</p> : hubs.map((hub) => (
                              <label key={hub.id} className="flex items-center gap-2 text-xs cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={form.hubIds.includes(hub.id)}
                                  onChange={(event) => setField('hubIds', event.target.checked ? [...form.hubIds, hub.id] : form.hubIds.filter((id) => id !== hub.id))}
                                  disabled={submitting}
                                />
                                {hub.name}{hub.active ? '' : ' (Inactive)'}
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    </Field>
                  )}
                </div>
              </div>

              {/* CARD: Access & Credentials */}
              <div id="staff-security" className="bg-white rounded-xl border border-border p-5 md:p-6 shadow-sm space-y-4">
                <div className="text-sm font-bold text-accent-foreground uppercase tracking-wider border-b border-border pb-2">
                  Access &amp; Credentials
                </div>

                <div className="space-y-4">
                  <Field label="Account Status" required>
                    <div className={`h-9 rounded-md border px-3 inline-flex items-center text-xs capitalize font-bold ${form.status === 'suspended' ? 'bg-red-50 border-red-500/40 text-red-700' : 'bg-emerald-50 border-emerald-500/40 text-emerald-700'}`}>{form.status}</div>
                    <p className="mt-1.5 text-[10px] text-muted-foreground">Use the employee list account action to restrict or restore Rider access, or suspend or reactivate staff access.</p>
                  </Field>

                  <Field
                    label={
                      mode === "edit"
                        ? "Password Changes"
                        : "Temporary Password"
                    }
                    error={errors.tempPassword}
                    required={mode === "create"}
                    controlId="employee-password"
                    innerRef={(el) => (fieldRefs.current.tempPassword = el)}
                    helper={
                      mode === "edit"
                        ? "Use Send Password Reset from the employee list. Passwords are never displayed here."
                        : "User will change this on first login."
                    }
                  >
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <input
                          id="employee-password"
                          type={showPassword ? "text" : "password"}
                          value={form.tempPassword}
                          onChange={(e) =>
                            setField("tempPassword", e.target.value)
                          }
                          placeholder={mode === "edit" ? "Use Send Password Reset" : "Min. 8 characters"}
                          className="ar-input pr-9"
                          autoComplete="new-password"
                          disabled={submitting || mode === "edit"}
                        />
                        {mode === "create" && <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>}
                      </div>
                      {mode === "create" && <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          const chars =
                            "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*";
                          let pass = "";
                          for (let i = 0; i < 12; i++) {
                            pass += chars.charAt(
                              Math.floor(Math.random() * chars.length),
                            );
                          }
                          setField("tempPassword", pass);
                          setShowPassword(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 h-9 rounded-md bg-white border border-border text-xs text-foreground hover:border-primary/30 hover:text-primary transition shrink-0 cursor-pointer font-semibold"
                      >
                        <Sparkles className="w-3.5 h-3.5" /> Generate
                      </button>}
                    </div>
                  </Field>

                  {mode === "create" ? (
                    <div className="rounded-lg border border-border bg-panel-bg/60 p-3.5 space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                        <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
                        <span>Credential Security Policy</span>
                      </div>
                      <ul className="text-[11px] text-muted-foreground space-y-1.5 leading-relaxed">
                        <li className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>Temporary password requires at least 8 characters.</span>
                        </li>
                        <li className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>Staff will be prompted to set a personal password upon first sign-in.</span>
                        </li>
                        <li className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>Account becomes active immediately upon saving.</span>
                        </li>
                      </ul>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-border bg-panel-bg/60 p-3.5 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                        <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
                        <span>Password Management</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Active staff passwords are encrypted and cannot be viewed or changed directly. Use the Send Password Reset action from the Users Registry list to dispatch a secure reset link.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
          </>
        )}

        {hasStepper && activeStep === 2 && (
          <div ref={(el) => { fieldRefs.current.allowedModules = el; }}>
            <UserModulePermissionsSection
              role={form.role as SidebarRole}
              selectedModules={form.allowedModules}
              onChange={(nextModules) => setField("allowedModules", nextModules)}
              userName={`${form.firstName} ${form.lastName}`.trim()}
              hubAccessScope={form.hubAccessScope}
              hubNames={hubs.filter((h) => form.hubIds.includes(h.id)).map((h) => h.name)}
              isTargetMainAdmin={isTargetMainAdmin}
              disabled={submitting}
              error={errors.allowedModules}
              stepperMode
            />
          </div>
        )}
      </div>

      {reviewOpen && pendingSavedUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-module-permissions-title"
          className="fixed inset-0 z-[1400] flex items-center justify-center p-4"
        >
          <div
            className="absolute inset-0 bg-foreground/50 backdrop-blur-xs"
            onClick={() => !submitting && setReviewOpen(false)}
          />
          <div className="relative z-[1410] flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-border bg-panel-bg/70 px-5 py-4">
              <div>
                <h2 id="review-module-permissions-title" className="text-base font-bold text-foreground">
                  Review Module Permissions
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Confirm allowed and hidden system modules before saving {pendingSavedUser.name}.
                </p>
              </div>
              <span className="rounded-md border border-primary/30 bg-accent px-2 py-0.5 text-[11px] font-bold uppercase text-accent-foreground">
                {ROLES.find((r) => r.value === pendingSavedUser.role)?.label ?? pendingSavedUser.role}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-border bg-panel-bg/60 p-3.5">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Account</span>
                  <p className="mt-0.5 font-semibold text-foreground">{pendingSavedUser.name}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{pendingSavedUser.email}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Hub Scope</span>
                  <p className="mt-0.5 font-semibold text-foreground">
                    {pendingSavedUser.hubAccessScope === "global"
                      ? "Global (All Hubs)"
                      : hubs.filter((h) => pendingSavedUser.authorizedHubIds?.includes(h.id)).map((h) => h.name).join(", ") || "Assigned Hubs"}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Module Access</span>
                  <p className="mt-0.5 font-semibold text-foreground tabular-nums">
                    {form.allowedModules.length} enabled · {Math.max(0, getDefaultModulesForRole(form.role as SidebarRole).length - form.allowedModules.length)} hidden
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {getAssignableCategoriesForRole(form.role as SidebarRole).map((category) => {
                  const selectedSet = new Set(form.allowedModules);
                  return (
                    <div key={category.id} className="rounded-xl border border-border p-3 space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        {category.title}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {category.modules.map((mod) => {
                          const enabled = selectedSet.has(mod.key);
                          return (
                            <span
                              key={mod.key}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold ${
                                enabled
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                  : "border-border bg-panel-bg text-muted-foreground line-through"
                              }`}
                            >
                              {mod.label}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border bg-panel-bg/60 px-5 py-3.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setReviewOpen(false)}
                className="h-9 rounded-md border border-border bg-white px-4 text-xs font-semibold text-foreground hover:border-primary/30 disabled:opacity-50 cursor-pointer"
              >
                Back to Edit
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void commitSave(pendingSavedUser)}
                className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-xs font-semibold text-white shadow-sm hover:bg-primary-hover disabled:opacity-60 cursor-pointer"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {mode === "edit" ? "Confirm & Save Changes" : "Confirm & Create User"}
              </button>
            </div>
          </div>
        </div>
      )}

      <StreetAddressPinpointModal
        open={pinpointModalOpen}
        onClose={() => setPinpointModalOpen(false)}
        currentStreetAddress={form.streetAddress}
        barangay={form.barangay}
        city={form.city}
        onConfirmAddress={(selectedStreet) => {
          setField("streetAddress", selectedStreet);
        }}
      />

      {cameraOpen && (
        <FaceCaptureModal
          riderName={`${form.firstName} ${form.lastName}`.trim() || "New rider"}
          seedAvatar={
            form.faceImage ??
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
              `${form.firstName} ${form.lastName}`.trim() || "capture",
            )}&backgroundColor=fff1e0`
          }
          onCancel={() => setCameraOpen(false)}
          onCapture={async (dataUrl, descriptor) => {
            setCameraOpen(false);
            setProcessingBiometrics(true);
            try {
              await new Promise<void>((resolve) => {
                window.setTimeout(resolve, 50);
              });

              if (!isValidFaceDescriptor(descriptor)) {
                const msg = "No face detected. Please align your face clearly in the camera frame and retry.";
                pushToast({
                  title: "Face Capture Incomplete",
                  description: msg,
                  tone: "warning",
                });
                clearFaceEnrollment(msg);
                return;
              }

              const compressed = await compressBase64Image(dataUrl);
              await verifyAndApplyFaceEnrollment(compressed, descriptor);
            } finally {
              setProcessingBiometrics(false);
            }
          }}
        />
      )}

      {processingBiometrics && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="biometric-processing-title"
          className="fixed inset-0 z-[1400] flex items-center justify-center p-4"
        >
          <div className="absolute inset-0 bg-foreground/60 backdrop-blur-sm" />
          <div className="relative z-[1410] w-full max-w-xs rounded-2xl border border-border bg-white p-6 shadow-2xl flex flex-col items-center text-center space-y-3">
            <div className="relative flex items-center justify-center w-14 h-14 rounded-full bg-accent border border-primary/20">
              <Loader2 className="w-7 h-7 text-primary animate-spin" />
            </div>
            <div className="space-y-1">
              <div id="biometric-processing-title" className="text-sm font-bold text-foreground">
                Processing Face Biometrics...
              </div>
              <p className="text-xs text-muted-foreground font-mono">
                Decrypting &amp; validating facial vector...
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  children,
  error,
  helper,
  innerRef,
  required = false,
  controlId,
}: {
  label: string;
  children: React.ReactNode;
  error?: string;
  helper?: string;
  innerRef?: (el: HTMLDivElement | null) => void;
  required?: boolean;
  controlId?: string;
}) {
  const fieldId = useId();
  const messageId = `${fieldId}-message`;
  const isDirectControl =
    isValidElement(children) &&
    typeof children.type === "string" &&
    ["input", "select", "textarea"].includes(children.type);
  const control = isDirectControl
    ? cloneElement(children as React.ReactElement<Record<string, unknown>>, {
        id: fieldId,
        "aria-required": required || undefined,
        "aria-invalid": Boolean(error),
        "aria-describedby": error || helper ? messageId : undefined,
      })
    : children;

  return (
    <div ref={innerRef} className="space-y-1 w-full">
      <label
        id={`${fieldId}-label`}
        htmlFor={isDirectControl ? fieldId : controlId}
        className="block text-[11px] uppercase tracking-[0.14em] text-muted-foreground font-semibold"
      >
        {label}{required && <><span className="text-red-600" aria-hidden="true"> *</span><span className="sr-only"> required</span></>}
      </label>
      {isDirectControl ? control : <div role="group" aria-labelledby={`${fieldId}-label`} aria-required={required || undefined} aria-invalid={Boolean(error)} aria-describedby={error || helper ? messageId : undefined}>{control}</div>}
      {error ? (
        <div id={messageId} className="text-[10px] text-red-600 font-medium" role="alert">{error}</div>
      ) : helper ? (
        <div id={messageId} className="text-[10px] text-muted-foreground font-medium">{helper}</div>
      ) : null}
    </div>
  );
}
