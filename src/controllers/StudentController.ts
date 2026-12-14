// src/controllers/StudentController.ts - Student business logic
import { Request, Response } from 'express';
import { StudentModel } from '../models/Student';
import { CreateStudentDto, UserRoleEnum } from '../types/interfaces';
import { StudentImportExportService } from '../services/StudentImportExportService';

/**
 * Personal identity numbers are for the DAK export, which only admins and
 * editors make. Instructors and staff read the same student lists for rosters
 * and kiosks, so the number is only selected for these two roles.
 */
const canSeePersonalNumber = (req: Request): boolean =>
  req.user?.role === UserRoleEnum.ADMIN || req.user?.role === UserRoleEnum.EDITOR;

const personalNumberProjection = (req: Request): string =>
  canSeePersonalNumber(req) ? '+personal_number' : '';

export class StudentController {
  private readonly studentImportExportService = new StudentImportExportService();

  // Get all students
  async getAllStudents(req: Request, res: Response): Promise<void> {
    try {
      const students = await StudentModel.find({}).select(personalNumberProjection(req));
      res.status(200).json({ success: true, data: students });
    } catch (error) {
      res.status(500).json({ 
        success: false, 
        message: 'Error fetching students',
        error: error.message 
      });
    }
  }

  // Get students by category
  async getStudentsByCategory(req: Request, res: Response): Promise<void> {
    try {
      const { category } = req.params;
      const students = await StudentModel.find({ categories: category }).select(
        personalNumberProjection(req)
      );
      res.status(200).json({ success: true, data: students });
    } catch (error) {
      res.status(500).json({ 
        success: false, 
        message: 'Error fetching students by category',
        error: error.message 
      });
    }
  }

  // Create a new student
  async createStudent(req: Request, res: Response): Promise<void> {
    try {
      const studentData: CreateStudentDto = { ...req.body };
      // A blank personal number means none; it is left out rather than stored empty.
      if (!studentData.personal_number) {
        delete studentData.personal_number;
      }
      const newStudent = new StudentModel(studentData);
      await newStudent.save();

      // Only admins and editors create students, and both may see the number.
      res.status(201).json({ 
        success: true, 
        message: 'Student created successfully',
        data: newStudent 
      });
    } catch (error) {
      if (error.name === 'ValidationError') {
        res.status(400).json({ 
          success: false, 
          message: 'Validation error',
          error: error.message 
        });
      } else if (error.code === 11000) {
        res.status(400).json({ 
          success: false, 
          message: 'Email already exists',
          error: 'Duplicate key error' 
        });
      } else {
        res.status(500).json({ 
          success: false, 
          message: 'Error creating student',
          error: error.message 
        });
      }
    }
  }

  // Update a student
  async updateStudent(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const updateData = req.body;
      
      // Prepare update operations
      const updateOps: any = { $set: {} };
      const unsetOps: any = {};
      
      // Process each field - if null, unset it, otherwise set it
      for (const [key, value] of Object.entries(updateData)) {
        // A blank personal number removes it, like null does for other fields.
        if (value === null || (key === 'personal_number' && value === '')) {
          unsetOps[key] = "";
        } else {
          updateOps.$set[key] = value;
        }
      }
      
      // Add $unset operation if there are fields to remove
      if (Object.keys(unsetOps).length > 0) {
        updateOps.$unset = unsetOps;
      }
      
      // If no fields to set, remove empty $set
      if (Object.keys(updateOps.$set).length === 0) {
        delete updateOps.$set;
      }
      
      const updatedStudent = await StudentModel.findByIdAndUpdate(
        id, 
        updateOps, 
        { new: true, runValidators: true }
      ).select(personalNumberProjection(req));

      if (!updatedStudent) {
        res.status(404).json({ 
          success: false, 
          message: 'Student not found' 
        });
        return;
      }

      res.status(200).json({ 
        success: true, 
        message: 'Student updated successfully',
        data: updatedStudent 
      });
    } catch (error) {
      res.status(500).json({ 
        success: false, 
        message: 'Error updating student',
        error: error.message 
      });
    }
  }

  // Delete a student
  async deleteStudent(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      // Returned to the caller, so the personal number stays excluded (select: false).
      const deletedStudent = await StudentModel.findByIdAndDelete(id);

      if (!deletedStudent) {
        res.status(404).json({ 
          success: false, 
          message: 'Student not found' 
        });
        return;
      }

      res.status(200).json({ 
        success: true, 
        message: 'Student deleted successfully',
        data: deletedStudent 
      });
    } catch (error) {
      res.status(500).json({ 
        success: false, 
        message: 'Error deleting student',
        error: error.message 
      });
    }
  }

  exportStudentsCsv = async (req: Request, res: Response): Promise<void> => {
    try {
      const csv = await this.studentImportExportService.exportStudentsCsv();
      const dateStamp = new Date().toISOString().slice(0, 10);

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="students-${dateStamp}.csv"`);
      res.status(200).send(csv);
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Error exporting students',
        error: error.message,
      });
    }
  }

  previewStudentImport = async (req: Request, res: Response): Promise<void> => {
    try {
      const result = await this.studentImportExportService.previewImport(req.body.csvContent);
      res.status(200).json({
        success: true,
        message: 'Student import preview generated successfully',
        data: result,
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message: 'Error previewing student import',
        error: error.message,
      });
    }
  }

  applyStudentImport = async (req: Request, res: Response): Promise<void> => {
    try {
      const result = await this.studentImportExportService.applyImport(
        req.body.csvContent,
        req.body.actionOverrides
      );
      res.status(200).json({
        success: true,
        message: 'Student import applied successfully',
        data: result,
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message: 'Error applying student import',
        error: error.message,
      });
    }
  }
}

export const studentController = new StudentController();
