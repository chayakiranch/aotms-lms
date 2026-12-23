# Document lessons

In the course editor, choose Document and use Upload documents to attach PDF or PPTX files. Each file may be up to 25 MB. PowerPoint files are converted to PDF when uploaded. Students view the resulting documents in the classroom.

The backend needs LibreOffice Impress and the `soffice` executable for PPTX conversion. The Docker image installs it. For local Windows development, install LibreOffice and set `LIBREOFFICE_PATH` to the full path to `soffice.exe` before starting the backend. PDF uploads work without LibreOffice.

Document files are stored in `LESSON_VIDEO_DIR`. Use persistent private storage in deployment and back it up with the course database. Restart the backend after updating configuration.

Replace legacy document links with uploaded files before publishing a document lesson. Removing an attachment from a lesson does not delete its stored file.
