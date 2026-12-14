import { StudentModel } from '../../models/Student';
import { StudentStatusEnum } from '../../types/interfaces';
import { StudentImportExportService } from '../../services/StudentImportExportService';

describe('StudentImportExportService', () => {
  const service = new StudentImportExportService();

  it('exports students as CSV with stable headers and sanitized values', async () => {
    await StudentModel.create({
      name: '=Dangerous Name',
      email: 'export@example.com',
      categories: ['barn', 'vuxen'],
      belt_level: '10kyu',
      phone: '070-123456',
      emergency_contact: {
        name: 'Parent',
        phone: '070-999999',
      },
      active: true,
      status: StudentStatusEnum.ACTIVE,
    });

    const csv = await service.exportStudentsCsv();

    const [header, dataRow] = csv.trim().split('\n');

    expect(header).toBe(
      'name,email,categories,belt_level,phone,emergency_contact_name,emergency_contact_phone,active,status,personal_number'
    );
    expect(dataRow).toContain("'=Dangerous Name");
    expect(dataRow).toContain('barn|vuxen');
    expect(dataRow).toContain('export@example.com');
  });

  it('previews imports and reports row validation issues before any write', async () => {
    const csv = [
      'name,email,categories,belt_level,phone,emergency_contact_name,emergency_contact_phone,active,status',
      'Valid Student,valid@example.com,barn|vuxen,10kyu,070-111111,Parent,070-222222,true,active',
      'Invalid Category,invalid-category@example.com,unknown,10kyu,070-333333,Parent,070-444444,true,active',
      'Duplicate Email,valid@example.com,barn,10kyu,070-555555,Parent,070-666666,true,active',
      ',missing-name@example.com,barn,10kyu,070-777777,Parent,070-888888,true,active',
    ].join('\n');

    const preview = await service.previewImport(csv);

    expect(preview.summary.totalRows).toBe(4);
    expect(preview.summary.validRows).toBe(1);
    expect(preview.summary.invalidRows).toBe(3);
    expect(preview.rows[0]).toEqual(
      expect.objectContaining({
        rowNumber: 2,
        action: 'create',
        valid: true,
        normalizedStudent: expect.objectContaining({
          email: 'valid@example.com',
          categories: ['barn', 'vuxen'],
        }),
      })
    );
    expect(preview.rows[1].errors).toContain('Invalid category: unknown');
    expect(preview.rows[1].displayStudent).toEqual(
      expect.objectContaining({
        name: 'Invalid Category',
        email: 'invalid-category@example.com',
        categories: ['unknown'],
        belt_level: '10kyu',
      })
    );
    expect(preview.rows[2].errors).toContain('Duplicate email in file: valid@example.com');
    expect(preview.rows[3].errors).toContain('Name is required');
    expect(preview.rows[3].displayStudent).toEqual(
      expect.objectContaining({
        email: 'missing-name@example.com',
        categories: ['barn'],
        belt_level: '10kyu',
      })
    );
    expect(await StudentModel.countDocuments()).toBe(0);
  });

  it('applies imports by creating new students and updating existing students keyed by email', async () => {
    await StudentModel.create({
      name: 'Existing Student',
      email: 'existing@example.com',
      categories: ['barn'],
      belt_level: '10kyu',
      phone: '070-101010',
      emergency_contact: {
        name: 'Old Contact',
        phone: '070-202020',
      },
      active: true,
      status: StudentStatusEnum.ACTIVE,
    });

    const csv = [
      'name,email,categories,belt_level,phone,emergency_contact_name,emergency_contact_phone,active,status',
      'Existing Student Updated,existing@example.com,vuxen,9kyu,070-303030,New Contact,070-404040,false,inactive',
      'Brand New Student,new@example.com,barn|ungdom,10kyu,070-505050,Guardian,070-606060,true,active',
    ].join('\n');

    const result = await service.applyImport(csv);

    expect(result.summary.created).toBe(1);
    expect(result.summary.updated).toBe(1);
    expect(result.summary.skipped).toBe(0);
    expect(result.summary.invalidRows).toBe(0);

    const updatedStudent = await StudentModel.findOne({ email: 'existing@example.com' }).lean();
    const newStudent = await StudentModel.findOne({ email: 'new@example.com' }).lean();

    expect(updatedStudent).toEqual(
      expect.objectContaining({
        name: 'Existing Student Updated',
        categories: ['vuxen'],
        belt_level: '9kyu',
        phone: '070-303030',
        active: false,
        status: StudentStatusEnum.INACTIVE,
      })
    );
    expect(updatedStudent?.emergency_contact).toEqual({
      name: 'New Contact',
      phone: '070-404040',
    });

    expect(newStudent).toEqual(
      expect.objectContaining({
        name: 'Brand New Student',
        email: 'new@example.com',
        categories: ['barn', 'ungdom'],
      })
    );
  });

  it('accepts semicolon-delimited CSV imports', async () => {
    const csv = [
      'name;email;categories;belt_level;phone;emergency_contact_name;emergency_contact_phone;active;status',
      'Semicolon Student;semicolon@example.com;barn|vuxen;10kyu;070-999111;Guardian;070-999222;true;active',
    ].join('\n');

    const preview = await service.previewImport(csv);

    expect(preview.summary.totalRows).toBe(1);
    expect(preview.summary.validRows).toBe(1);
    expect(preview.summary.invalidRows).toBe(0);
    expect(preview.rows[0]).toEqual(
      expect.objectContaining({
        valid: true,
        action: 'create',
        normalizedStudent: expect.objectContaining({
          email: 'semicolon@example.com',
          categories: ['barn', 'vuxen'],
        }),
      })
    );
  });

  it('restores formula-sanitized phone numbers from exported CSV on import', async () => {
    const csv = [
      'name,email,categories,belt_level,phone,emergency_contact_name,emergency_contact_phone,active,status',
      "Test Student,test@example.com,avancerad,10kyu,'+46700000,Parent,'+46700000001,true,active",
    ].join('\n');

    const preview = await service.previewImport(csv);

    expect(preview.rows[0]).toEqual(
      expect.objectContaining({
        valid: true,
        normalizedStudent: expect.objectContaining({
          phone: '+46700000',
          emergency_contact: expect.objectContaining({
            phone: '+46700000001',
          }),
        }),
        displayStudent: expect.objectContaining({
          name: 'Test Student',
          email: 'test@example.com',
        }),
      })
    );
  });

  it('accepts rows with a missing belt level as valid', async () => {
    const csv = [
      'name,email,categories,belt_level,phone,emergency_contact_name,emergency_contact_phone,active,status',
      'No Belt Student,no-belt@example.com,barn,,070-111222,Parent,070-333444,true,active',
    ].join('\n');

    const preview = await service.previewImport(csv);

    expect(preview.summary.validRows).toBe(1);
    expect(preview.rows[0].errors).not.toContain('Belt level is required');
    expect(preview.rows[0]).toEqual(
      expect.objectContaining({
        valid: true,
        normalizedStudent: expect.objectContaining({ belt_level: '' }),
      })
    );

    const result = await service.applyImport(csv);
    expect(result.summary.created).toBe(1);

    const created = await StudentModel.findOne({ email: 'no-belt@example.com' }).lean();
    expect(created?.belt_level).toBe('');
  });

  it('accepts categories regardless of letter casing', async () => {
    const csv = [
      'name,email,categories,belt_level,phone,emergency_contact_name,emergency_contact_phone,active,status',
      'Mixed Case,mixed-case@example.com,Barn|UNGDOM,10kyu,070-111222,Parent,070-333444,true,active',
    ].join('\n');

    const preview = await service.previewImport(csv);

    expect(preview.summary.validRows).toBe(1);
    expect(preview.rows[0].errors).toHaveLength(0);
    expect(preview.rows[0].normalizedStudent?.categories).toEqual(['barn', 'ungdom']);
  });

  it('applies valid rows while skipping invalid rows and user-skipped rows', async () => {
    await StudentModel.create({
      name: 'Existing Student',
      email: 'existing@example.com',
      categories: ['barn'],
      belt_level: '10kyu',
      phone: '070-101010',
      emergency_contact: {
        name: 'Old Contact',
        phone: '070-202020',
      },
      active: true,
      status: StudentStatusEnum.ACTIVE,
    });

    const csv = [
      'name,email,categories,belt_level,phone,emergency_contact_name,emergency_contact_phone,active,status',
      'Existing Student Updated,existing@example.com,vuxen,9kyu,070-303030,New Contact,070-404040,false,inactive',
      'Brand New Student,new@example.com,barn|ungdom,10kyu,070-505050,Guardian,070-606060,true,active',
      'Broken Student,broken@example.com,unknown,10kyu,070-707070,Guardian,070-808080,true,active',
    ].join('\n');

    const result = await service.applyImport(csv, { 2: 'skip' });

    expect(result.summary.created).toBe(1);
    expect(result.summary.updated).toBe(0);
    expect(result.summary.skipped).toBe(2);
    expect(result.summary.invalidRows).toBe(1);
    expect(result.rows.find((row) => row.rowNumber === 2)?.action).toBe('skip');

    const existingStudent = await StudentModel.findOne({ email: 'existing@example.com' }).lean();
    const newStudent = await StudentModel.findOne({ email: 'new@example.com' }).lean();

    expect(existingStudent).toEqual(
      expect.objectContaining({
        name: 'Existing Student',
        categories: ['barn'],
      })
    );
    expect(newStudent).toEqual(
      expect.objectContaining({
        name: 'Brand New Student',
      })
    );
  });

  describe('personal numbers', () => {
    const HEADER =
      'name,email,categories,belt_level,phone,emergency_contact_name,emergency_contact_phone,active,status,personal_number';

    it('exports the personal number as YYYYMMDD-NNNN', async () => {
      await StudentModel.create({
        name: 'Tolvan Tolvansson',
        email: 'tolvan@example.com',
        categories: ['vuxen'],
        personal_number: '191212121212',
      });

      const csv = await service.exportStudentsCsv();
      const [, dataRow] = csv.trim().split('\n');

      expect(dataRow.endsWith(',19121212-1212')).toBe(true);
    });

    it('imports a personal number in any usual form and stores twelve digits', async () => {
      const csv = [
        HEADER,
        'Tolvan Tolvansson,tolvan@example.com,vuxen,,,,,true,active,121212+1212',
      ].join('\n');

      const result = await service.applyImport(csv);

      expect(result.summary.created).toBe(1);
      const student = await StudentModel.findOne({ email: 'tolvan@example.com' })
        .select('+personal_number')
        .lean();
      expect(student?.personal_number).toBe('191212121212');
      expect(result.rows[0].displayStudent.has_personal_number).toBe(true);
    });

    it('rejects an invalid personal number without repeating it in the error', async () => {
      const csv = [HEADER, 'Wrong Number,wrong@example.com,vuxen,,,,,true,active,19121212-1213'].join(
        '\n'
      );

      const preview = await service.previewImport(csv);

      expect(preview.rows[0].valid).toBe(false);
      expect(preview.rows[0].errors).toEqual(['Invalid personal number (expected YYYYMMDD-NNNN)']);
    });

    it('keeps a stored number when the cell is blank or the file has no such column', async () => {
      await StudentModel.create({
        name: 'Tolvan Tolvansson',
        email: 'tolvan@example.com',
        categories: ['vuxen'],
        personal_number: '191212121212',
      });

      await service.applyImport(
        [HEADER, 'Tolvan Updated,tolvan@example.com,vuxen,,,,,true,active,'].join('\n')
      );
      await service.applyImport(
        [
          'name,email,categories,belt_level,phone,emergency_contact_name,emergency_contact_phone,active,status',
          'Tolvan Legacy,tolvan@example.com,vuxen,,,,,true,active',
        ].join('\n')
      );

      const student = await StudentModel.findOne({ email: 'tolvan@example.com' })
        .select('+personal_number')
        .lean();
      expect(student?.name).toBe('Tolvan Legacy');
      expect(student?.personal_number).toBe('191212121212');
    });

    it('never returns the number from a query that does not ask for it', async () => {
      await StudentModel.create({
        name: 'Tolvan Tolvansson',
        email: 'tolvan@example.com',
        categories: ['vuxen'],
        personal_number: '191212121212',
      });

      const student = await StudentModel.findOne({ email: 'tolvan@example.com' }).lean();

      expect(student).not.toHaveProperty('personal_number');
    });
  });
});
