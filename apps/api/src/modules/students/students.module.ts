import { Module } from '@nestjs/common';
import { PeopleModule } from '../people/people.module.js';
import { DeletedPhotoPurger } from './deleted-photo-purger.js';
import { StudentGuardiansService } from './student-guardians.service.js';
import { StudentLifecycleService } from './student-lifecycle.service.js';
import { StudentLinksController } from './student-links.controller.js';
import { StudentPhotoService } from './student-photo.service.js';
import { StudentsController } from './students.controller.js';
import { StudentsService } from './students.service.js';

@Module({
  imports: [PeopleModule],
  controllers: [StudentsController, StudentLinksController],
  providers: [
    StudentsService,
    StudentLifecycleService,
    StudentGuardiansService,
    StudentPhotoService,
    DeletedPhotoPurger,
  ],
  exports: [StudentGuardiansService, DeletedPhotoPurger],
})
export class StudentsModule {}
