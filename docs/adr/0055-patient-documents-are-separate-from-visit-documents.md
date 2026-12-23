# Patient Documents Are Separate From Visit Documents

Staff need to attach identity scans, insurance cards and earlier reports while registering a Patient, before any Visit exists. Visit Documents could not hold them: every row belongs to a Visit, and a Visit that is Completed or Cancelled can no longer be edited.

**Own table.** `patient_document` mirrors `visit_document` but belongs to a Patient. One shared table with a nullable Visit was rejected, because Visit Documents follow the Visit's editing rules and have their own Permissions, and every query would have had to tell the two kinds apart.

**Upload first, save with the record.** As with Visits, a file goes to Blob first and only its metadata rides the registration payload, so the documents are saved in the same transaction as the Patient. A file that is uploaded and then abandoned stays in Blob unreferenced, which Visit Documents already accept.

**Only this Tenant's files.** Patient Documents accept only Blob URLs under the Tenant's own `patient-documents` folder, because the URL is later opened in the preview and passed to Blob on delete. A retried request can save the same upload twice, so the file is deleted only with the last Patient Document that uses it.

**No new Permissions.** Patient Documents are part of the Patient record: `patient:read` lists them, `patient:create` uploads during registration, and `patient:update` adds and removes them. Adding and removing are Audit Events, including the documents added at registration.
