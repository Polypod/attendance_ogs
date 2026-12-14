"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { createApiClient } from "@/lib/api";
import { useConfig } from "@/hooks/useConfig";
import { useAuth } from "@/hooks/useAuth";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { ArrowDown, ArrowUp, ArrowUpDown, Trash2, Edit, Plus, BarChart2 } from "lucide-react";
import { logger } from "@/lib/logger";
import {
  buildCreateStudentPayload,
  buildUpdateStudentPayload,
  computeAttendanceStats,
  filterStudentsByActive,
  filterStudentsByCategories,
  formatPersonalNumber,
} from "@/app/dashboard/students/studentHelpers";

type AttendanceRecord = {
  _id: string;
  date?: string;
  status: string;
  category?: string;
  notes?: string;
  class_schedule_id?: {
    _id: string;
    date?: string;
    start_time?: string;
    end_time?: string;
    class_id?: { name: string; instructor: string };
  };
};

type Student = {
  _id: string;
  name: string;
  categories: string[]; // Array of categories
  belt_level: string;
  email?: string;
  phone?: string;
  emergency_contact?: {
    name?: string;
    phone?: string;
  };
  active?: boolean;
  /** Twelve digits; only sent to admins and editors. */
  personal_number?: string;
  /** Set for students synced from the member register (OGS). */
  external_id?: string;
};

type StudentSortField = "name" | "categories" | "belt_level" | "email" | "phone" | "personal_number";
type SortDirection = "asc" | "desc";

export default function StudentsPage() {
  const { data: session, status } = useSession();
  const { isAdmin, isEditor } = useAuth();
  // The backend only sends personal numbers to these two roles.
  const canSeePersonalNumber = isAdmin || isEditor;
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showOnlyActive, setShowOnlyActive] = useState(true);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [sortField, setSortField] = useState<StudentSortField>("name");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");

  // Fetch config for dropdowns
  const { config, loading: configLoading } = useConfig();

  // Dialog states
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);

  // Attendance summary dialog
  const [attendanceDialogOpen, setAttendanceDialogOpen] = useState(false);
  const [attendanceStudent, setAttendanceStudent] = useState<Student | null>(null);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [attendanceLoading, setAttendanceLoading] = useState(false);

  // Form state for create student
  const [createForm, setCreateForm] = useState({
    name: "",
    categories: [] as string[],
    belt_level: "",
    email: "",
    phone: "",
    emergency_contact: {
      name: "",
      phone: "",
    },
    active: true,
    personal_number: "",
  });

  // Form state for edit student (email cannot be changed after creation)
  const [editForm, setEditForm] = useState({
    name: "",
    categories: [] as string[],
    belt_level: "",
    phone: "",
    emergency_contact: {
      name: "",
      phone: "",
    },
    active: true,
    personal_number: "",
  });

  // Fetch students
  useEffect(() => {
    const debug = logger.isDebugEnabled();
    if (debug) {
      logger.debug('StudentsPage.session_state', {
        status,
        hasSession: !!session,
        hasAccessToken: !!session?.accessToken,
      });
    }
    if (status === 'authenticated' && session?.accessToken) {
      fetchStudents();
    } else if (status === 'unauthenticated') {
      setLoading(false);
      setError('Not authenticated');
    }
  }, [status, session]);

  async function fetchStudents() {
    const debug = logger.isDebugEnabled();
    if (!session?.accessToken) {
      if (debug) {
        logger.debug('StudentsPage.fetchStudents_skipped_no_token');
      }
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const api = createApiClient((session as any)?.accessToken);
      if (debug) {
        logger.debug('StudentsPage.fetchStudents_calling_api');
      }
      const data = await api.get("/api/students");
      if (debug) {
        logger.debug('StudentsPage.fetchStudents_success', {
          count: Array.isArray(data?.data) ? data.data.length : undefined,
        });
      }
      setStudents(data.data || []);
    } catch (e: unknown) {
      logger.error('StudentsPage.fetchStudents_failed', {
        message: e instanceof Error ? e.message : 'Unknown error',
      });
      if (e instanceof Error) setError(e.message);
      else setError("Failed to fetch students");
    } finally {
      if (debug) {
        logger.debug('StudentsPage.fetchStudents_complete');
      }
      setLoading(false);
    }
  }

  // Create student
  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.accessToken) return;
    setError(null);
    try {
      const api = createApiClient((session as any)?.accessToken);
      const payload = buildCreateStudentPayload(
        canSeePersonalNumber ? createForm : { ...createForm, personal_number: undefined }
      );
      const data = await api.post("/api/students", payload);
      setStudents((prev) => [...prev, data.data]);
      setCreateDialogOpen(false);
      setCreateForm({
        name: "",
        categories: [],
        belt_level: "",
        email: "",
        phone: "",
        emergency_contact: {
          name: "",
          phone: "",
        },
        active: true,
        personal_number: "",
      });
    } catch (e: unknown) {
      if (e instanceof Error) setError(e.message);
      else setError("Failed to create student");
    }
  }

  // Edit student
  async function handleEditStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStudent || !session?.accessToken) return;
    setError(null);
    try {
      const api = createApiClient((session as any)?.accessToken);
      const payload = buildUpdateStudentPayload(
        canSeePersonalNumber ? editForm : { ...editForm, personal_number: undefined }
      );
      const data = await api.put(`/api/students/${selectedStudent._id}`, payload);
      setStudents((prev) =>
        prev.map((s) => (s._id === selectedStudent._id ? data.data : s))
      );
      setEditDialogOpen(false);
      setSelectedStudent(null);
    } catch (e: unknown) {
      if (e instanceof Error) setError(e.message);
      else setError("Failed to update student");
    }
  }

  // Delete student
  async function handleDeleteStudent() {
    if (!selectedStudent || !session?.accessToken) return;
    setError(null);
    try {
      const api = createApiClient((session as any)?.accessToken);
      await api.delete(`/api/students/${selectedStudent._id}`);
      setStudents((prev) => prev.filter((s) => s._id !== selectedStudent._id));
      setDeleteDialogOpen(false);
      setSelectedStudent(null);
    } catch (e: unknown) {
      if (e instanceof Error) setError(e.message);
      else setError("Failed to delete student");
    }
  }

  // Open edit dialog with student data
  function openEditDialog(student: Student) {
    setSelectedStudent(student);
    setEditForm({
      name: student.name,
      categories: student.categories,
      belt_level: student.belt_level,
      phone: student.phone || "",
      emergency_contact: {
        name: student.emergency_contact?.name || "",
        phone: student.emergency_contact?.phone || "",
      },
      active: student.active !== undefined ? student.active : true,
      personal_number: formatPersonalNumber(student.personal_number),
    });
    setEditDialogOpen(true);
  }

  // Open delete dialog
  function openDeleteDialog(student: Student) {
    setSelectedStudent(student);
    setDeleteDialogOpen(true);
  }

  function handleSort(field: StudentSortField) {
    if (sortField === field) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }

    setSortField(field);
    setSortDirection("asc");
  }

  function getStudentSortValue(student: Student, field: StudentSortField): string {
    switch (field) {
      case "name":
        return student.name ?? "";
      case "categories":
        return student.categories?.join(", ") ?? "";
      case "belt_level":
        return config?.beltLevels.find((belt) => belt.value === student.belt_level)?.label ?? student.belt_level ?? "";
      case "email":
        return student.email ?? "";
      case "phone":
        return student.phone ?? "";
      case "personal_number":
        return student.personal_number ?? "";
      default:
        return "";
    }
  }

  function renderSortIcon(field: StudentSortField) {
    if (sortField !== field) {
      return <ArrowUpDown className="h-4 w-4 text-muted-foreground" />;
    }

    if (sortDirection === "asc") {
      return <ArrowUp className="h-4 w-4" />;
    }

    return <ArrowDown className="h-4 w-4" />;
  }

  const availableCategories = (config?.categories ?? []).slice().sort((a, b) => a.order - b.order);

  const filteredStudents = filterStudentsByCategories(
    filterStudentsByActive(students, showOnlyActive),
    selectedCategories
  );

  const visibleStudents = [...filteredStudents].sort((left, right) => {
    const leftValue = getStudentSortValue(left, sortField);
    const rightValue = getStudentSortValue(right, sortField);
    const direction = sortDirection === "asc" ? 1 : -1;

    return leftValue.localeCompare(rightValue, "sv", { sensitivity: "base" }) * direction;
  });

  async function openAttendanceDialog(student: Student) {
    setAttendanceStudent(student);
    setAttendanceDialogOpen(true);
    setAttendanceRecords([]);
    setAttendanceLoading(true);
    try {
      const api = createApiClient((session as any)?.accessToken);
      const data = await api.get(`/api/attendance/student/${student._id}`);
      setAttendanceRecords(data.data || []);
    } catch {
      setAttendanceRecords([]);
    } finally {
      setAttendanceLoading(false);
    }
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Student Management</h1>
          <p className="text-muted-foreground mt-1">
            Create and manage students
          </p>
        </div>

        {/* Create Student Dialog */}
        <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="w-4 h-4 mr-2" />
              Create Student
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <form onSubmit={handleCreateStudent}>
              <DialogHeader>
                <DialogTitle>Create New Student</DialogTitle>
                <DialogDescription>
                  Add a new student to your system
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div>
                  <label htmlFor="create-name" className="block text-sm font-medium mb-1">
                    Name *
                  </label>
                  <Input
                    id="create-name"
                    value={createForm.name}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, name: e.target.value })
                    }
                    required
                  />
                </div>

                <div>
                  <label htmlFor="create-categories" className="block text-sm font-medium mb-1">
                    Categories * (hold Ctrl/Cmd to select multiple)
                  </label>
                  <select
                    id="create-categories"
                    className="w-full border rounded-md px-3 py-2"
                    multiple
                    size={4}
                    value={createForm.categories}
                    onChange={(e) => {
                      const selected = Array.from(e.target.selectedOptions, option => option.value);
                      setCreateForm({ ...createForm, categories: selected });
                    }}
                    required
                    disabled={configLoading}
                  >
                    {config?.categories
                      .sort((a, b) => a.order - b.order)
                      .map((cat) => (
                        <option key={cat.value} value={cat.value}>
                          {cat.label}
                        </option>
                      ))}
                  </select>
                  {createForm.categories.length > 0 && (
                    <p className="text-sm text-gray-600 mt-1">
                      Selected: {createForm.categories.join(", ")}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="create-belt-level" className="block text-sm font-medium mb-1">
                    Belt Level *
                  </label>
                  <select
                    id="create-belt-level"
                    className="w-full border rounded-md px-3 py-2"
                    value={createForm.belt_level}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, belt_level: e.target.value })
                    }
                    required
                    disabled={configLoading}
                  >
                    <option value="">Select belt level...</option>
                    {config?.beltLevels
                      .sort((a, b) => a.rank - b.rank)
                      .map((belt) => (
                        <option key={belt.value} value={belt.value}>
                          {belt.label}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="create-email" className="block text-sm font-medium mb-1">
                    Email *
                  </label>
                  <Input
                    id="create-email"
                    type="email"
                    value={createForm.email}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, email: e.target.value })
                    }
                    required
                  />
                  <p className="text-sm text-gray-500 mt-1">Email is required and cannot be changed later</p>
                </div>

                <div>
                  <label htmlFor="create-phone" className="block text-sm font-medium mb-1">
                    Phone
                  </label>
                  <Input
                    id="create-phone"
                    type="tel"
                    value={createForm.phone}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, phone: e.target.value })
                    }
                    placeholder="Optional"
                  />
                </div>

                {canSeePersonalNumber && (
                  <div>
                    <label htmlFor="create-personal-number" className="block text-sm font-medium mb-1">
                      Personnummer
                    </label>
                    <Input
                      id="create-personal-number"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={13}
                      value={createForm.personal_number}
                      onChange={(e) =>
                        setCreateForm({ ...createForm, personal_number: e.target.value })
                      }
                      placeholder="YYYYMMDD-NNNN (optional)"
                    />
                    <p className="text-sm text-gray-500 mt-1">
                      Needed for the DAK export (LOK-stöd). Only admins and editors see it.
                    </p>
                  </div>
                )}

                <div className="border-t pt-4 mt-4">
                  <h3 className="text-sm font-semibold mb-3">Emergency Contact (Optional)</h3>
                  
                  <div className="space-y-4">
                    <div>
                      <label htmlFor="create-emergency-name" className="block text-sm font-medium mb-1">
                        Emergency Contact Name
                      </label>
                      <Input
                        id="create-emergency-name"
                        type="text"
                        value={createForm.emergency_contact.name}
                        onChange={(e) =>
                          setCreateForm({ 
                            ...createForm, 
                            emergency_contact: { 
                              ...createForm.emergency_contact, 
                              name: e.target.value 
                            } 
                          })
                        }
                        placeholder="Optional"
                      />
                    </div>

                    <div>
                      <label htmlFor="create-emergency-phone" className="block text-sm font-medium mb-1">
                        Emergency Contact Phone
                      </label>
                      <Input
                        id="create-emergency-phone"
                        type="tel"
                        value={createForm.emergency_contact.phone}
                        onChange={(e) =>
                          setCreateForm({ 
                            ...createForm, 
                            emergency_contact: { 
                              ...createForm.emergency_contact, 
                              phone: e.target.value 
                            } 
                          })
                        }
                        placeholder="Optional"
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t pt-4 mt-4">
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="create-active"
                      checked={createForm.active}
                      onCheckedChange={(checked) =>
                        setCreateForm({ ...createForm, active: checked === true })
                      }
                    />
                    <label
                      htmlFor="create-active"
                      className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                    >
                      Active Student
                    </label>
                  </div>
                  <p className="text-sm text-gray-500 mt-1 ml-6">
                    Check this box to mark the student as active (default is checked)
                  </p>
                </div>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={configLoading}>
                  Create Student
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {error && (
        <Card className="p-4 bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800">
          <p className="text-red-800 dark:text-red-200">{error}</p>
        </Card>
      )}

      {(loading || configLoading) ? (
        <Card className="p-6">
          <p className="text-center text-muted-foreground">Loading students...</p>
        </Card>
      ) : students.length === 0 ? (
        <Card className="p-6">
          <p className="text-center text-muted-foreground">
            No students found. Create your first student to get started.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="space-y-3">
              <label
                htmlFor="filter-active"
                className="flex items-center gap-2 text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer select-none"
              >
                <Checkbox
                  id="filter-active"
                  checked={showOnlyActive}
                  onCheckedChange={(checked) => setShowOnlyActive(checked === true)}
                />
                <span>Show only active students</span>
              </label>

              {availableCategories.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="text-sm text-muted-foreground">Filter by category:</span>
                  {availableCategories.map((cat) => {
                    const checked = selectedCategories.includes(cat.value);
                    const id = `filter-category-${cat.value}`;
                    return (
                      <label
                        key={cat.value}
                        htmlFor={id}
                        className="flex items-center gap-2 text-sm leading-none cursor-pointer select-none"
                      >
                        <Checkbox
                          id={id}
                          checked={checked}
                          onCheckedChange={(v) => {
                            const nextChecked = v === true;
                            setSelectedCategories((prev) => {
                              if (nextChecked) return prev.includes(cat.value) ? prev : [...prev, cat.value];
                              return prev.filter((c) => c !== cat.value);
                            });
                          }}
                        />
                        <span>{cat.label}</span>
                      </label>
                    );
                  })}

                  {selectedCategories.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2"
                      onClick={() => setSelectedCategories([])}
                    >
                      Clear
                    </Button>
                  )}
                </div>
              )}
            </div>
          </Card>
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="-ml-3 h-auto px-3 py-1 font-semibold"
                      onClick={() => handleSort("name")}
                    >
                      Name
                      {renderSortIcon("name")}
                    </Button>
                  </TableHead>
                  <TableHead>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="-ml-3 h-auto px-3 py-1 font-semibold"
                      onClick={() => handleSort("categories")}
                    >
                      Categories
                      {renderSortIcon("categories")}
                    </Button>
                  </TableHead>
                  <TableHead>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="-ml-3 h-auto px-3 py-1 font-semibold"
                      onClick={() => handleSort("belt_level")}
                    >
                      Belt Level
                      {renderSortIcon("belt_level")}
                    </Button>
                  </TableHead>
                  <TableHead>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="-ml-3 h-auto px-3 py-1 font-semibold"
                      onClick={() => handleSort("email")}
                    >
                      Email
                      {renderSortIcon("email")}
                    </Button>
                  </TableHead>
                  {canSeePersonalNumber && (
                    <TableHead>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="-ml-3 h-auto px-3 py-1 font-semibold"
                        onClick={() => handleSort("personal_number")}
                      >
                        Personnummer
                        {renderSortIcon("personal_number")}
                      </Button>
                    </TableHead>
                  )}
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleStudents.map((student) => (
                <TableRow key={student._id}>
                  <TableCell
                    className="font-medium cursor-pointer hover:text-primary hover:underline"
                    onClick={() => openAttendanceDialog(student)}
                  >
                    {student.name}
                  </TableCell>
                  <TableCell>
                    {student.categories?.join(", ") || "N/A"}
                  </TableCell>
                  <TableCell>
                    {config?.beltLevels.find(b => b.value === student.belt_level)?.label || student.belt_level}
                  </TableCell>
                  <TableCell>{student.email || "N/A"}</TableCell>
                  {canSeePersonalNumber && (
                    <TableCell className="whitespace-nowrap tabular-nums">
                      {student.personal_number ? (
                        formatPersonalNumber(student.personal_number)
                      ) : (
                        <span className="text-muted-foreground" title="No personal number: the student cannot be included in a DAK export">
                          Saknas
                        </span>
                      )}
                    </TableCell>
                  )}
                  <TableCell className="text-right space-x-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openAttendanceDialog(student)}
                      title="View attendance"
                    >
                      <BarChart2 className="w-4 h-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEditDialog(student)}
                    >
                      <Edit className="w-4 h-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openDeleteDialog(student)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        </div>
      )}

      {/* Edit Student Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <form onSubmit={handleEditStudent}>
            <DialogHeader>
              <DialogTitle>Edit Student</DialogTitle>
              <DialogDescription>
                Update student information
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div>
                <label htmlFor="edit-name" className="block text-sm font-medium mb-1">
                  Name *
                </label>
                <Input
                  id="edit-name"
                  value={editForm.name}
                  onChange={(e) =>
                    setEditForm({ ...editForm, name: e.target.value })
                  }
                  required
                />
              </div>

              <div>
                <label htmlFor="edit-categories" className="block text-sm font-medium mb-1">
                  Categories * (hold Ctrl/Cmd to select multiple)
                </label>
                <select
                  id="edit-categories"
                  className="w-full border rounded-md px-3 py-2"
                  multiple
                  size={4}
                  value={editForm.categories}
                  onChange={(e) => {
                    const selected = Array.from(e.target.selectedOptions, option => option.value);
                    setEditForm({ ...editForm, categories: selected });
                  }}
                  required
                  disabled={configLoading}
                >
                  {config?.categories
                    .sort((a, b) => a.order - b.order)
                    .map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.label}
                      </option>
                    ))}
                </select>
                {editForm.categories.length > 0 && (
                  <p className="text-sm text-gray-600 mt-1">
                    Selected: {editForm.categories.join(", ")}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="edit-belt-level" className="block text-sm font-medium mb-1">
                  Belt Level *
                </label>
                <select
                  id="edit-belt-level"
                  className="w-full border rounded-md px-3 py-2"
                  value={editForm.belt_level}
                  onChange={(e) =>
                    setEditForm({ ...editForm, belt_level: e.target.value })
                  }
                  required
                  disabled={configLoading}
                >
                  <option value="">Select belt level...</option>
                  {config?.beltLevels
                    .sort((a, b) => a.rank - b.rank)
                    .map((belt) => (
                      <option key={belt.value} value={belt.value}>
                        {belt.label}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label htmlFor="edit-email" className="block text-sm font-medium mb-1">
                  Email (cannot be changed)
                </label>
                <Input
                  id="edit-email"
                  type="email"
                  value={selectedStudent?.email || ""}
                  disabled
                  className="bg-gray-100"
                />
              </div>

              <div>
                <label htmlFor="edit-phone" className="block text-sm font-medium mb-1">
                  Phone
                </label>
                <Input
                  id="edit-phone"
                  type="tel"
                  value={editForm.phone || ""}
                  onChange={(e) =>
                    setEditForm({ ...editForm, phone: e.target.value })
                  }
                  placeholder="Optional - clear to remove"
                />
              </div>

              {canSeePersonalNumber && (
                <div>
                  <label htmlFor="edit-personal-number" className="block text-sm font-medium mb-1">
                    Personnummer
                  </label>
                  <Input
                    id="edit-personal-number"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={13}
                    value={editForm.personal_number || ""}
                    onChange={(e) =>
                      setEditForm({ ...editForm, personal_number: e.target.value })
                    }
                    placeholder="YYYYMMDD-NNNN - clear to remove"
                  />
                  <p className="text-sm text-gray-500 mt-1">
                    {selectedStudent?.external_id
                      ? "Synced from OGS: the next member sync replaces it with the number in the member register."
                      : "Needed for the DAK export (LOK-stöd). Only admins and editors see it."}
                  </p>
                </div>
              )}

              <div className="border-t pt-4 mt-4">
                <h3 className="text-sm font-semibold mb-3">Emergency Contact (Optional)</h3>
                
                <div className="space-y-4">
                  <div>
                    <label htmlFor="edit-emergency-name" className="block text-sm font-medium mb-1">
                      Emergency Contact Name
                    </label>
                    <Input
                      id="edit-emergency-name"
                      type="text"
                      value={editForm.emergency_contact?.name || ""}
                      onChange={(e) =>
                        setEditForm({ 
                          ...editForm, 
                          emergency_contact: { 
                            name: e.target.value,
                            phone: editForm.emergency_contact?.phone || ""
                          } 
                        })
                      }
                      placeholder="Optional - clear to remove"
                    />
                  </div>

                  <div>
                    <label htmlFor="edit-emergency-phone" className="block text-sm font-medium mb-1">
                      Emergency Contact Phone
                    </label>
                    <Input
                      id="edit-emergency-phone"
                      type="tel"
                      value={editForm.emergency_contact?.phone || ""}
                      onChange={(e) =>
                        setEditForm({ 
                          ...editForm, 
                          emergency_contact: { 
                            name: editForm.emergency_contact?.name || "",
                            phone: e.target.value
                          } 
                        })
                      }
                      placeholder="Optional - clear to remove"
                    />
                  </div>
                </div>
              </div>

              <div className="border-t pt-4 mt-4">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="edit-active"
                    checked={editForm.active}
                    onCheckedChange={(checked) =>
                      setEditForm({ ...editForm, active: checked === true })
                    }
                  />
                  <label
                    htmlFor="edit-active"
                    className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                  >
                    Active Student
                  </label>
                </div>
                <p className="text-sm text-gray-500 mt-1 ml-6">
                  Uncheck this box to mark the student as inactive
                </p>
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={configLoading}>
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Student Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Student</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete &quot;{selectedStudent?.name}&quot;? This action
              cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDeleteStudent}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Student Attendance Summary Dialog */}
      <Dialog open={attendanceDialogOpen} onOpenChange={setAttendanceDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BarChart2 className="w-5 h-5" />
              Attendance – {attendanceStudent?.name}
            </DialogTitle>
            <DialogDescription>
              All registered attendance records for this student.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            {attendanceLoading ? (
              <p className="text-sm text-muted-foreground">Loading attendance...</p>
            ) : attendanceRecords.length === 0 ? (
              <p className="text-sm text-muted-foreground">No attendance records found.</p>
            ) : (() => {
              const { total, present, late, excused, absent, pct } = computeAttendanceStats(attendanceRecords);

              return (
                <div className="space-y-4">
                  {/* Stats row */}
                  <div className="grid grid-cols-4 gap-2 text-center text-sm">
                    <div className="rounded-md border p-2 bg-green-50">
                      <p className="text-2xl font-bold text-green-700">{present}</p>
                      <p className="text-xs text-muted-foreground">Present</p>
                    </div>
                    <div className="rounded-md border p-2 bg-yellow-50">
                      <p className="text-2xl font-bold text-yellow-700">{late}</p>
                      <p className="text-xs text-muted-foreground">Late</p>
                    </div>
                    <div className="rounded-md border p-2 bg-blue-50">
                      <p className="text-2xl font-bold text-blue-700">{excused}</p>
                      <p className="text-xs text-muted-foreground">Excused</p>
                    </div>
                    <div className="rounded-md border p-2 bg-red-50">
                      <p className="text-2xl font-bold text-red-700">{absent}</p>
                      <p className="text-xs text-muted-foreground">Absent</p>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Attendance rate: <strong>{pct}%</strong> ({total} sessions total)
                  </p>

                  {/* Records table */}
                  <div className="rounded-md border overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50">
                        <tr>
                          <th className="text-left px-3 py-2 font-medium">Date</th>
                          <th className="text-left px-3 py-2 font-medium">Class</th>
                          <th className="text-left px-3 py-2 font-medium">Time</th>
                          <th className="text-left px-3 py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attendanceRecords.map((a) => {
                          const dateStr = a.date
                            ? new Date(a.date).toLocaleDateString('sv-SE')
                            : a.class_schedule_id?.date
                              ? new Date(a.class_schedule_id.date).toLocaleDateString('sv-SE')
                              : '—';
                          const className = a.class_schedule_id?.class_id?.name || '—';
                          const time = a.class_schedule_id?.start_time && a.class_schedule_id?.end_time
                            ? `${a.class_schedule_id.start_time} – ${a.class_schedule_id.end_time}`
                            : '—';
                          return (
                            <tr key={a._id} className="border-t">
                              <td className="px-3 py-2">{dateStr}</td>
                              <td className="px-3 py-2">{className}</td>
                              <td className="px-3 py-2">{time}</td>
                              <td className="px-3 py-2">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                                  a.status === 'present' ? 'bg-green-100 text-green-800' :
                                  a.status === 'absent' ? 'bg-red-100 text-red-800' :
                                  a.status === 'late' ? 'bg-yellow-100 text-yellow-800' :
                                  a.status === 'excused' ? 'bg-blue-100 text-blue-800' :
                                  'bg-gray-100 text-gray-800'
                                }`}>{a.status}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAttendanceDialogOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
