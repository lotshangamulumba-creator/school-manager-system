import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { SchoolProfile, StudentTrimesterResult, SchoolLevel } from '../types';
import { DEFAULT_SCHOOL_PROFILE } from '../data/schoolProfile';
import { contrastingTextColor, hexToRgb } from './colors';

function addSchoolLogo(doc: jsPDF, profile: SchoolProfile, x: number, y: number, size: number) {
  if (!profile.logoDataUrl) return;
  const format = profile.logoDataUrl.startsWith('data:image/png;') ? 'PNG' :
    profile.logoDataUrl.startsWith('data:image/jpeg;') ? 'JPEG' : null;
  if (format) doc.addImage(profile.logoDataUrl, format, x, y, size, size);
}

/**
 * Helper to render the watermark on the current page
 */
function drawWatermark(doc: jsPDF, pageWidth: number, schoolProfile: SchoolProfile) {
  doc.saveGraphicsState();
  doc.setTextColor(230, 236, 245);
  doc.setFontSize(54);
  doc.setFont('helvetica', 'bold');
  doc.text('MonPilot', pageWidth / 2, 140, { align: 'center', angle: 45 });
  doc.setFontSize(14);
  doc.text(`${schoolProfile.schoolName} - ${schoolProfile.city}`, pageWidth / 2, 160, { align: 'center', angle: 45 });
  doc.restoreGraphicsState();
}

/**
 * Renders a complete student report card on the current page of doc
 */
export function renderStudentBulletinPage(
  doc: jsPDF,
  res: StudentTrimesterResult,
  className: string,
  level: SchoolLevel,
  trimester: string,
  classTotalStudents: number,
  schoolProfile: SchoolProfile = DEFAULT_SCHOOL_PROFILE
) {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Watermark MonPilot
  drawWatermark(doc, pageWidth, schoolProfile);

  const primaryColor = hexToRgb(schoolProfile.primaryColor);
  const primaryTextColor = contrastingTextColor(schoolProfile.primaryColor);
  const secondaryTextColor = contrastingTextColor(schoolProfile.secondaryColor);

  // Official Header - République du Congo
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('RÉPUBLIQUE DU CONGO', 14, 14);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(schoolProfile.motto || 'Unité - Travail - Progrès', 14, 18);
  doc.text("MINISTÈRE DE L'ENSEIGNEMENT PRÉSCOLAIRE,", 14, 22);
  doc.text('PRIMAIRE, SECONDAIRE ET DE L’ALPHABÉTISATION', 14, 26);

  // School Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...primaryColor);
  doc.setFontSize(Math.min(10, Math.max(6, 90 / Math.max(doc.getTextWidth(schoolProfile.schoolName), 1) * 10)));
  doc.text(schoolProfile.schoolName.toUpperCase(), pageWidth - 14, 14, { align: 'right', maxWidth: 90 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(schoolProfile.address || schoolProfile.city, pageWidth - 14, 18, { align: 'right', maxWidth: 90 });
  const contactLine = [schoolProfile.phone, schoolProfile.email].filter(Boolean).join(' • ');
  if (contactLine) doc.text(contactLine, pageWidth - 14, 22, { align: 'right', maxWidth: 90 });
  doc.text('Année Scolaire : 2025 - 2026', pageWidth - 14, 26, {
    align: 'right', maxWidth: 90,
  });
  addSchoolLogo(doc, schoolProfile, pageWidth / 2 - 7, 9, 14);

  // Divider Line
  doc.setDrawColor(...primaryColor);
  doc.setLineWidth(0.7);
  doc.line(14, 29, pageWidth - 14, 29);

  // Bulletin Title Box
  doc.setFillColor(...primaryColor);
  doc.roundedRect(14, 32, pageWidth - 28, 10, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...primaryTextColor);
  const titleText = `BULLETIN DE NOTES DU ${trimester.toUpperCase()}`;
  doc.text(titleText, pageWidth / 2, 38.5, { align: 'center' });

  // Student Identity Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, 45, pageWidth - 28, 19, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Élève : ${res.student.lastName.toUpperCase()} ${res.student.firstName}`, 18, 51);
  doc.text(`Matricule : ${res.student.id}`, pageWidth - 60, 51);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Niveau & Classe : ${level} - ${className} (Effectif : ${classTotalStudents})`, 18, 56);
  doc.text(`Sexe : ${res.student.gender}  |  Né(e) le : ${res.student.dob}`, pageWidth - 60, 56);

  doc.text(`Contact Parents : ${res.student.parentPhone}`, 18, 61);
  doc.text('Session : Trimestrielle Régulière', pageWidth - 60, 61);

  // Subject Grades Table
  const subjectRows = res.subjectResults.map((sr) => [
    `${sr.subjectName} (${sr.specialty})`,
    sr.coeff.toString(),
    sr.evalAvg.toFixed(2),
    sr.devAvg.toFixed(2),
    sr.subjectAvg.toFixed(2),
    sr.points.toFixed(2),
    `${sr.rank}e / ${sr.rankedStudentCount}`,
    sr.appreciation,
  ]);

  const headers = [['Matières & Spécialités', 'Coeff', 'Éval.', 'Devoirs', 'Moy./20', 'Points', 'Rang Matière', 'Appréciation']];

  autoTable(doc, {
    startY: 67,
    head: headers,
    body: subjectRows,
    theme: 'grid',
    headStyles: {
      fillColor: primaryColor,
      textColor: primaryTextColor,
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'center',
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
    },
    columnStyles: {
      0: { cellWidth: 48 },
      1: { halign: 'center', cellWidth: 14 },
      2: { halign: 'center', cellWidth: 16 },
      3: { halign: 'center', cellWidth: 16 },
      4: { halign: 'center', fontStyle: 'bold', cellWidth: 18 },
      5: { halign: 'center', cellWidth: 18 },
      6: { halign: 'center', fontStyle: 'bold', cellWidth: 26 },
      7: { cellWidth: 26 },
    },
    alternateRowStyles: {
      fillColor: [250, 250, 250],
    },
  });

  const tableFinalY = (doc as any).lastAutoTable?.finalY || 160;

  // Specialty Breakdown & General Summary Table
  const specialtyAverage = (average: number | null) =>
    average === null ? '' : `${average.toFixed(2)} / 20`;
  const specialtyRank = (rank: number | null, rankedCount: number) =>
    rank === null ? '' : `${rank}e sur ${rankedCount}`;
  const summaryRows = [
    [
      'Spécialité SCIENCES (Maths, Phys., SVT)',
      specialtyAverage(res.sciencesAvg),
      specialtyRank(res.sciencesRank, res.sciencesStudentCount),
      'Total des Points :',
      `${res.totalPoints.toFixed(2)}`,
    ],
    [
      'Spécialité LITTÉRATURE (Français, Anglais, H-G)',
      specialtyAverage(res.literatureAvg),
      specialtyRank(res.literatureRank, res.literatureStudentCount),
      'Total Coefficients :',
      `${res.totalCoeff}`,
    ],
    [
      'Spécialité SPORTIVE (EPS)',
      specialtyAverage(res.epsAvg),
      specialtyRank(res.epsRank, res.epsStudentCount),
      'MOYENNE TRIMESTRIELLE :',
      `${res.generalAvg.toFixed(2)} / 20`,
    ],
    [
      'Mention Officielle du Conseil :',
      res.mention.split('(')[0].trim(),
      '',
      'RANG GÉNÉRAL :',
      `${res.generalRank}e sur ${classTotalStudents}`,
    ],
  ];

  const summaryHeaders = [['CLASSEMENT PAR SPÉCIALITÉ', 'MOYENNE', 'RANG SPÉCIALITÉ', 'RÉCAPITULATIF GÉNÉRAL', 'RÉSULTAT']];

  autoTable(doc, {
    startY: tableFinalY + 5,
    head: summaryHeaders,
    body: summaryRows,
    theme: 'grid',
    headStyles: {
      fillColor: hexToRgb(schoolProfile.secondaryColor),
      textColor: secondaryTextColor,
      fontSize: 7.5,
      halign: 'center',
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
    },
    columnStyles: {
      0: { cellWidth: 60 },
      1: { halign: 'center', cellWidth: 24 },
      2: { halign: 'center', cellWidth: 32 },
      3: { fontStyle: 'bold', cellWidth: 42 },
      4: { halign: 'center', fontStyle: 'bold', cellWidth: 24 },
    },
  });

  const summaryFinalY = (doc as any).lastAutoTable?.finalY || 215;

  // Signatures Section
  const sigY = summaryFinalY + 12;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('Le Titulaire / Professeur Principal', 25, sigY);
  doc.text('Signature des Parents / Tuteurs', pageWidth / 2, sigY, {
    align: 'center',
  });
  doc.text(schoolProfile.principalName, pageWidth - 25, sigY, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(148, 163, 184);
  doc.text('Observation & Visa', 32, sigY + 16);
  doc.text('Date & Signature', pageWidth / 2, sigY + 16, { align: 'center' });
  doc.text(schoolProfile.directorOfStudiesName, pageWidth - 32, sigY + 16, { align: 'right' });
}

/**
 * Exports one single individual bulletin PDF
 */
export function generateStudentBulletinPDF(
  res: StudentTrimesterResult,
  className: string,
  level: SchoolLevel,
  trimester: string,
  classTotalStudents: number,
  schoolProfile: SchoolProfile = DEFAULT_SCHOOL_PROFILE
) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  renderStudentBulletinPage(doc, res, className, level, trimester, classTotalStudents, schoolProfile);

  const fileName = `Bulletin_${res.student.lastName}_${res.student.firstName}_${className.replace(/\s+/g, '_')}_${trimester.replace(/\s+/g, '_')}.pdf`;
  doc.save(fileName);
}

/**
 * EXPORTS A SINGLE COMBINED PDF CONTAINING ALL CLASS BULLETINS ASSEMBLED PER TRIMESTER
 * Uses jsPDF and doc.addPage() for a clean, unified multi-page publication document
 */
export function generateAllClassBulletinsCombinedPDF(
  results: StudentTrimesterResult[],
  className: string,
  level: SchoolLevel,
  trimester: string,
  schoolProfile: SchoolProfile = DEFAULT_SCHOOL_PROFILE
) {
  if (!results || results.length === 0) return;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  results.forEach((res, index) => {
    if (index > 0) {
      doc.addPage();
    }
    renderStudentBulletinPage(doc, res, className, level, trimester, results.length, schoolProfile);
  });

  const fileName = `Bulletins_Complets_Classe_${className.replace(/\s+/g, '_')}_${trimester.replace(/\s+/g, '_')}.pdf`;

  doc.save(fileName);
}

/**
 * Exports Class Summary / Palmarès PDF
 */
export function generateClassResultsPDF(
  results: StudentTrimesterResult[],
  className: string,
  level: SchoolLevel,
  trimester: string,
  schoolProfile: SchoolProfile = DEFAULT_SCHOOL_PROFILE
) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const primaryColor = hexToRgb(schoolProfile.primaryColor);
  const primaryTextColor = contrastingTextColor(schoolProfile.primaryColor);

  // Watermark MonPilot
  drawWatermark(doc, pageWidth, schoolProfile);

  // Header - République du Congo
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('RÉPUBLIQUE DU CONGO', 14, 15);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(schoolProfile.motto || 'Unité - Travail - Progrès', 14, 19);
  doc.text("MINISTÈRE DE L'ENSEIGNEMENT PRÉSCOLAIRE,", 14, 23);
  doc.text('PRIMAIRE, SECONDAIRE ET DE L’ALPHABÉTISATION', 14, 27);

  // Header - School profile
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...primaryColor);
  doc.setFontSize(Math.min(10, Math.max(6, 90 / Math.max(doc.getTextWidth(schoolProfile.schoolName), 1) * 10)));
  doc.text(schoolProfile.schoolName.toUpperCase(), pageWidth - 14, 15, { align: 'right', maxWidth: 90 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(schoolProfile.address || schoolProfile.city, pageWidth - 14, 19, { align: 'right', maxWidth: 90 });
  const contactLine = [schoolProfile.phone, schoolProfile.email].filter(Boolean).join(' • ');
  if (contactLine) doc.text(contactLine, pageWidth - 14, 23, { align: 'right', maxWidth: 90 });
  doc.text(
    `${level.toUpperCase()} • Année Scolaire 2025-2026 • Classe : ${className}`,
    pageWidth - 14,
    27,
    { align: 'right', maxWidth: 90 }
  );
  addSchoolLogo(doc, schoolProfile, pageWidth / 2 - 7, 9, 14);

  // Divider
  doc.setDrawColor(...primaryColor);
  doc.setLineWidth(0.8);
  doc.line(14, 31, pageWidth - 14, 31);

  // Title Box
  doc.setFillColor(...primaryColor);
  doc.roundedRect(14, 35, pageWidth - 28, 12, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...primaryTextColor);
  const palmaresTitle = `PALMARÈS DES RÉSULTATS TRIMESTRIELS - ${trimester.toUpperCase()}`;
  doc.text(palmaresTitle, pageWidth / 2, 42.5, { align: 'center' });

  // Table Data
  const tableRows = results.map((r) => [
    `${r.generalRank}e`,
    r.student.id,
    `${r.student.lastName.toUpperCase()} ${r.student.firstName}`,
    r.sciencesAvg === null ? '' : `${r.sciencesAvg.toFixed(2)} (${r.sciencesRank}e)`,
    r.literatureAvg === null ? '' : `${r.literatureAvg.toFixed(2)} (${r.literatureRank}e)`,
    r.epsAvg === null ? '' : `${r.epsAvg.toFixed(2)} (${r.epsRank}e)`,
    `${r.generalAvg.toFixed(2)} / 20`,
    r.mention.split('(')[0].trim(),
  ]);

  const headers = [['Rang', 'Matricule', 'Nom & Prénom de l’Élève', 'Sciences', 'Littérature', 'EPS', 'Moyenne', 'Mention']];

  autoTable(doc, {
    startY: 51,
    head: headers,
    body: tableRows,
    theme: 'grid',
    headStyles: {
      fillColor: primaryColor,
      textColor: primaryTextColor,
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'center',
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 14 },
      1: { halign: 'center', cellWidth: 20 },
      2: { cellWidth: 50 },
      3: { halign: 'center', cellWidth: 25 },
      4: { halign: 'center', cellWidth: 25 },
      5: { halign: 'center', cellWidth: 18 },
      6: { halign: 'center', fontStyle: 'bold', cellWidth: 22 },
      7: { cellWidth: 28 },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  const finalY = (doc as any).lastAutoTable?.finalY || 160;

  // Class Statistics Summary
  if (results.length > 0) {
    const moys = results.map((r) => r.generalAvg);
    const classAvg = (moys.reduce((a, b) => a + b, 0) / moys.length).toFixed(2);
    const highest = Math.max(...moys).toFixed(2);
    const lowest = Math.min(...moys).toFixed(2);
    const passCount = moys.filter((m) => m >= 10).length;
    const passRate = ((passCount / moys.length) * 100).toFixed(1);

    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(14, finalY + 6, pageWidth - 28, 14, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...primaryColor);

    const statsText = `STATISTIQUES : Effectif: ${results.length} élèves | Moyenne de Classe: ${classAvg}/20 | Plus Forte: ${highest} | Plus Faible: ${lowest} | Réussite (>=10): ${passRate}% (${passCount}/${results.length})`;

    doc.text(statsText, pageWidth / 2, finalY + 14.5, { align: 'center' });
  }

  // Signatures
  const sigY = finalY + 28;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Le Professeur Principal', 35, sigY);
  doc.text(schoolProfile.directorOfStudiesName, pageWidth - 70, sigY);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('Visa & Signature', 40, sigY + 15);
  doc.text('Cachet de l’Établissement', pageWidth - 65, sigY + 15);

  const schoolFileName = schoolProfile.schoolName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_');
  doc.save(`Palmares_${schoolFileName}_${className.replace(/\s+/g, '_')}_${trimester.replace(/\s+/g, '_')}.pdf`);
}
