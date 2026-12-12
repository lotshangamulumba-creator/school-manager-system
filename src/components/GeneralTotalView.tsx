import React, { useState } from 'react';
import { EstablishmentSpecialtyStat, SchoolLevel, SchoolProfile } from '../types';
import { MidnightButton } from './MidnightButton';
import { DEFAULT_SCHOOL_PROFILE } from '../data/schoolProfile';
import {
  Trophy,
  Award,
  BookOpen,
  FlaskConical,
  Activity,
  Layers,
  School,
  Download,
  Filter,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { contrastingTextColor, hexToRgb } from '../utils/colors';

interface GeneralTotalViewProps {
  stats: EstablishmentSpecialtyStat;
  trimester: string;
  isFrench: boolean;
  schoolProfile?: SchoolProfile;
}

export const GeneralTotalView: React.FC<GeneralTotalViewProps> = ({
  stats,
  trimester,
  isFrench,
  schoolProfile = DEFAULT_SCHOOL_PROFILE,
}) => {
  const [selectedLevelFilter, setSelectedLevelFilter] = useState<'ALL' | SchoolLevel>('ALL');

  const filteredLevels =
    selectedLevelFilter === 'ALL'
      ? stats.levels
      : stats.levels.filter((l) => l.level === selectedLevelFilter);

  // Identify top classes per specialty across the whole school
  const allClasses = stats.levels.flatMap((l) => l.classes);
  const bestSciClass = [...allClasses]
    .filter((cls) => cls.sciencesAvg !== null)
    .sort((a, b) => (b.sciencesAvg ?? 0) - (a.sciencesAvg ?? 0))[0];
  const bestLitClass = [...allClasses]
    .filter((cls) => cls.literatureAvg !== null)
    .sort((a, b) => (b.literatureAvg ?? 0) - (a.literatureAvg ?? 0))[0];
  const bestEpsClass = [...allClasses]
    .filter((cls) => cls.epsAvg !== null)
    .sort((a, b) => (b.epsAvg ?? 0) - (a.epsAvg ?? 0))[0];
  const formatAverage = (count: number, average: number | null) =>
    count > 0 && average !== null ? average.toFixed(2) : '-';

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const primaryColor = hexToRgb(schoolProfile.primaryColor);
    const primaryTextColor = contrastingTextColor(schoolProfile.primaryColor);

    // Watermark
    doc.saveGraphicsState();
    doc.setTextColor(235, 240, 248);
    doc.setFontSize(45);
    doc.setFont('helvetica', 'bold');
    doc.text(`MonPilot - ${schoolProfile.schoolName}`, pageWidth / 2, 110, { align: 'center', angle: 25 });
    doc.restoreGraphicsState();

    // Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(...primaryColor);
    doc.text(`${schoolProfile.schoolName.toUpperCase()} - ${schoolProfile.city.toUpperCase()}`, 14, 15);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text('RÉPUBLIQUE DU CONGO • MINISTÈRE DE L’ENSEIGNEMENT', 14, 20);
    if (schoolProfile.logoDataUrl?.startsWith('data:image/png;')) {
      doc.addImage(schoolProfile.logoDataUrl, 'PNG', pageWidth - 34, 5, 18, 18);
    } else if (schoolProfile.logoDataUrl?.startsWith('data:image/jpeg;')) {
      doc.addImage(schoolProfile.logoDataUrl, 'JPEG', pageWidth - 34, 5, 18, 18);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `TABLEAU GÉNÉRAL RÉCAPITULATIF DES MOYENNES PAR SPÉCIALITÉ - ${trimester.toUpperCase()}`,
      pageWidth / 2,
      28,
      { align: 'center' }
    );

    const tableRows: (string | number)[][] = [];

    stats.levels.forEach((lvl) => {
      lvl.classes.forEach((cls) => {
        tableRows.push([
          cls.level,
          cls.className,
          cls.studentCount,
          formatAverage(cls.sciencesStudentCount, cls.sciencesAvg),
          formatAverage(cls.literatureStudentCount, cls.literatureAvg),
          formatAverage(cls.epsStudentCount, cls.epsAvg),
          formatAverage(cls.studentCount, cls.generalAvg),
          cls.studentCount > 0 ? `${cls.bestStudentName} (${cls.bestStudentAvg.toFixed(2)})` : '-',
        ]);
      });

      // Level total row
      tableRows.push([
        `TOTAL / MOYENNE ${lvl.level.toUpperCase()}`,
        `${lvl.classesCount} Classes`,
        lvl.totalStudents,
        formatAverage(lvl.sciencesStudentCount, lvl.sciencesAvg),
        formatAverage(lvl.literatureStudentCount, lvl.literatureAvg),
        formatAverage(lvl.epsStudentCount, lvl.epsAvg),
        formatAverage(lvl.totalStudents, lvl.generalAvg),
        `Bilan ${lvl.level}`,
      ]);
    });

    // Grand total row
    tableRows.push([
      'GRAND TOTAL GÉNÉRAL ÉTABLISSEMENT',
      `${stats.totalClasses} Classes`,
      stats.totalStudents,
      formatAverage(stats.sciencesStudentCount, stats.sciencesAvg),
      formatAverage(stats.literatureStudentCount, stats.literatureAvg),
      formatAverage(stats.epsStudentCount, stats.epsAvg),
      formatAverage(stats.totalStudents, stats.generalAvg),
      'Moyenne Établissement',
    ]);

    autoTable(doc, {
      startY: 33,
      head: [
        [
          'Cycle / Niveau',
          'Classe',
          'Élèves évalués',
          'Moy. Sciences /20',
          'Moy. Littérature /20',
          'Moy. EPS /20',
          'Moyenne Générale /20',
          'Major de la Classe',
        ],
      ],
      body: tableRows,
      theme: 'grid',
      headStyles: {
        fillColor: primaryColor,
        textColor: primaryTextColor,
        fontSize: 8.5,
        halign: 'center',
        fontStyle: 'bold',
      },
      styles: {
        fontSize: 7.5,
        cellPadding: 2,
      },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 35 },
        1: { fontStyle: 'bold', cellWidth: 25 },
        2: { halign: 'center', cellWidth: 18 },
        3: { halign: 'center', cellWidth: 28 },
        4: { halign: 'center', cellWidth: 30 },
        5: { halign: 'center', cellWidth: 22 },
        6: { halign: 'center', fontStyle: 'bold', cellWidth: 32 },
        7: { cellWidth: 'auto' },
      },
      didParseCell: (data) => {
        const raw0 = String(data.row.raw[0] || '');
        if (raw0.includes('GRAND TOTAL')) {
          data.cell.styles.fillColor = primaryColor;
          data.cell.styles.textColor = primaryTextColor;
          data.cell.styles.fontStyle = 'bold';
        } else if (raw0.includes('TOTAL / MOYENNE')) {
          data.cell.styles.fillColor = [224, 235, 250];
          data.cell.styles.textColor = primaryColor;
          data.cell.styles.fontStyle = 'bold';
        }
      },
    });

    const schoolFileName = schoolProfile.schoolName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_');
    doc.save(`${schoolFileName}_Total_General_Specialites_${trimester.replace(/\s+/g, '_')}.pdf`);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#1E3A5F]" />
            <h2 className="text-base md:text-lg font-bold text-slate-800">
              {isFrench
                ? 'Total Général & Moyennes par Spécialité'
                : 'General Total & Specialty Averages'}
            </h2>
            <span className="bg-[#1E3A5F] text-white text-[11px] font-bold px-2.5 py-0.5 rounded-full">
              {trimester}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isFrench
              ? 'Synthèse complète des moyennes par spécialité (Sciences, Littérature, EPS) pour chaque classe de chaque cycle'
              : 'Complete summary of specialty averages (Sciences, Literature, PE) for each class across all school levels'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Export PDF Button */}
          <MidnightButton onClick={handleExportPdf} size="sm">
            <Download className="w-4 h-4 mr-1.5 inline" />
            {isFrench ? 'Exporter Bilan PDF' : 'Export Summary PDF'}
          </MidnightButton>
        </div>
      </div>

      {/* Top Highlights Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Grand Total Établissement */}
        <div className="bg-[#1E3A5F] text-white rounded-xl p-4 shadow-sm border border-slate-700">
          <div className="flex items-center justify-between text-sky-300 text-xs font-semibold mb-2">
            <span className="flex items-center gap-1.5">
              <School className="w-4 h-4" />
              {schoolProfile.schoolName}
            </span>
            <span className="text-[11px] bg-sky-900/80 px-2 py-0.5 rounded">
              {stats.totalStudents} élèves évalués
            </span>
          </div>
          <div className="text-2xl font-black">{formatAverage(stats.totalStudents, stats.generalAvg)}{stats.totalStudents > 0 ? ' / 20' : ''}</div>
          <div className="text-[11px] text-sky-200 mt-1 flex justify-between">
            <span>{stats.totalClasses} classes actives</span>
            <span>Moyenne Générale</span>
          </div>
        </div>

        {/* 2. Meilleure Classe Sciences */}
        <div className="bg-white rounded-xl p-4 shadow-xs border border-slate-200">
          <div className="flex items-center justify-between text-indigo-700 text-xs font-semibold mb-2">
            <span className="flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4" />
              Major Sciences
            </span>
            <span className="text-[10px] bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded font-bold">
              {bestSciClass ? bestSciClass.className : '-'}
            </span>
          </div>
          <div className="text-xl font-extrabold text-slate-800">
            {bestSciClass ? `${formatAverage(bestSciClass.sciencesStudentCount, bestSciClass.sciencesAvg)} / 20` : '-'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex justify-between">
            <span>Niveau {bestSciClass?.level}</span>
            <span className="text-indigo-600 font-semibold">Moy. Établ. : {formatAverage(stats.sciencesStudentCount, stats.sciencesAvg)}</span>
          </div>
        </div>

        {/* 3. Meilleure Classe Littérature */}
        <div className="bg-white rounded-xl p-4 shadow-xs border border-slate-200">
          <div className="flex items-center justify-between text-amber-700 text-xs font-semibold mb-2">
            <span className="flex items-center gap-1.5">
              <BookOpen className="w-4 h-4" />
              Major Littérature
            </span>
            <span className="text-[10px] bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded font-bold">
              {bestLitClass ? bestLitClass.className : '-'}
            </span>
          </div>
          <div className="text-xl font-extrabold text-slate-800">
            {bestLitClass ? `${formatAverage(bestLitClass.literatureStudentCount, bestLitClass.literatureAvg)} / 20` : '-'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex justify-between">
            <span>Niveau {bestLitClass?.level}</span>
            <span className="text-amber-600 font-semibold">Moy. Établ. : {formatAverage(stats.literatureStudentCount, stats.literatureAvg)}</span>
          </div>
        </div>

        {/* 4. Meilleure Classe EPS */}
        <div className="bg-white rounded-xl p-4 shadow-xs border border-slate-200">
          <div className="flex items-center justify-between text-emerald-700 text-xs font-semibold mb-2">
            <span className="flex items-center gap-1.5">
              <Activity className="w-4 h-4" />
              Major EPS
            </span>
            <span className="text-[10px] bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-bold">
              {bestEpsClass ? bestEpsClass.className : '-'}
            </span>
          </div>
          <div className="text-xl font-extrabold text-slate-800">
            {bestEpsClass ? `${formatAverage(bestEpsClass.epsStudentCount, bestEpsClass.epsAvg)} / 20` : '-'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex justify-between">
            <span>Niveau {bestEpsClass?.level}</span>
            <span className="text-emerald-600 font-semibold">Moy. Établ. : {formatAverage(stats.epsStudentCount, stats.epsAvg)}</span>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <Filter className="w-4 h-4 text-slate-400 mr-1" />
        <span className="text-xs font-semibold text-slate-600">Filtrer par Cycle :</span>
        {(['ALL', 'Primaire', 'Collège', 'Lycée'] as const).map((lvl) => (
          <button
            key={lvl}
            onClick={() => setSelectedLevelFilter(lvl)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              selectedLevelFilter === lvl
                ? 'bg-[#1E3A5F] text-white shadow-xs'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
            }`}
          >
            {lvl === 'ALL' ? (isFrench ? 'Tous les Cycles' : 'All Levels') : lvl}
          </button>
        ))}
      </div>

      {/* Main Tables by Level */}
      <div className="space-y-6">
        {filteredLevels.map((lvlStat) => (
          <div
            key={lvlStat.level}
            className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
          >
            {/* Level Section Header */}
            <div className="bg-slate-100/90 border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1E3A5F]"></span>
                <h3 className="font-bold text-sm text-slate-800">
                  {isFrench ? `Cycle : ${lvlStat.level}` : `Level: ${lvlStat.level}`}
                </h3>
                <span className="text-xs text-slate-500">
                  ({lvlStat.classesCount} classes • {lvlStat.totalStudents} élèves évalués)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="text-indigo-700 font-medium">
                  Sciences : <b>{formatAverage(lvlStat.sciencesStudentCount, lvlStat.sciencesAvg)}</b>
                </span>
                <span className="text-amber-700 font-medium">
                  Littérature : <b>{formatAverage(lvlStat.literatureStudentCount, lvlStat.literatureAvg)}</b>
                </span>
                <span className="text-emerald-700 font-medium">
                  EPS : <b>{formatAverage(lvlStat.epsStudentCount, lvlStat.epsAvg)}</b>
                </span>
                <span className="bg-[#1E3A5F] text-white px-2 py-0.5 rounded font-bold">
                  Moy. Cycle : {formatAverage(lvlStat.totalStudents, lvlStat.generalAvg)}
                </span>
              </div>
            </div>

            {/* Classes Table */}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4">Classe</th>
                    <th className="py-2.5 px-3 text-center">Évalués</th>
                    <th className="py-2.5 px-3 text-center text-indigo-700">Moy. Sciences /20</th>
                    <th className="py-2.5 px-3 text-center text-amber-700">Moy. Littérature /20</th>
                    <th className="py-2.5 px-3 text-center text-emerald-700">Moy. EPS /20</th>
                    <th className="py-2.5 px-3 text-center font-bold text-slate-800">
                      Moyenne Générale /20
                    </th>
                    <th className="py-2.5 px-4">Major de la Classe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lvlStat.classes.map((cls) => (
                    <tr key={cls.className} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-4 font-bold text-[#1E3A5F]">{cls.className}</td>
                      <td className="py-2.5 px-3 text-center text-slate-600">{cls.studentCount}</td>
                      <td className="py-2.5 px-3 text-center font-semibold text-indigo-900 bg-indigo-50/20">
                        {formatAverage(cls.sciencesStudentCount, cls.sciencesAvg)}
                      </td>
                      <td className="py-2.5 px-3 text-center font-semibold text-amber-900 bg-amber-50/20">
                        {formatAverage(cls.literatureStudentCount, cls.literatureAvg)}
                      </td>
                      <td className="py-2.5 px-3 text-center font-semibold text-emerald-900 bg-emerald-50/20">
                        {formatAverage(cls.epsStudentCount, cls.epsAvg)}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded ${
                            cls.studentCount === 0
                              ? 'bg-slate-100 text-slate-500'
                              : cls.generalAvg >= 14
                              ? 'bg-emerald-100 text-emerald-800'
                              : cls.generalAvg >= 10
                              ? 'bg-sky-100 text-sky-900'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {formatAverage(cls.studentCount, cls.generalAvg)}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">
                        <div className="font-semibold text-slate-900">{cls.bestStudentName}</div>
                        <div className="text-[10px] text-amber-600 font-bold">
                          {cls.studentCount > 0 ? `Moy. : ${cls.bestStudentAvg.toFixed(2)} / 20` : ''}
                        </div>
                      </td>
                    </tr>
                  ))}

                  {/* Level Summary Row */}
                  <tr className="bg-sky-50/60 font-bold border-t-2 border-slate-200">
                    <td className="py-3 px-4 text-[#1E3A5F]">
                      TOTAL / MOYENNE {lvlStat.level.toUpperCase()}
                    </td>
                    <td className="py-3 px-3 text-center text-slate-800">{lvlStat.totalStudents}</td>
                    <td className="py-3 px-3 text-center text-indigo-950">
                      {formatAverage(lvlStat.sciencesStudentCount, lvlStat.sciencesAvg)}
                    </td>
                    <td className="py-3 px-3 text-center text-amber-950">
                      {formatAverage(lvlStat.literatureStudentCount, lvlStat.literatureAvg)}
                    </td>
                    <td className="py-3 px-3 text-center text-emerald-950">
                      {formatAverage(lvlStat.epsStudentCount, lvlStat.epsAvg)}
                    </td>
                    <td className="py-3 px-3 text-center text-[#1E3A5F] text-sm">
                      {formatAverage(lvlStat.totalStudents, lvlStat.generalAvg)}{lvlStat.totalStudents > 0 ? ' / 20' : ''}
                    </td>
                    <td className="py-3 px-4 text-slate-500 text-[11px]">
                      Moyenne générale pondérée du cycle
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        ))}

        {/* GRAND TOTAL GÉNÉRAL ÉTABLISSEMENT */}
        <div className="bg-[#1E3A5F] text-white rounded-xl p-5 shadow-lg border border-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-600/60 pb-4 mb-4">
            <div>
              <h3 className="text-base md:text-lg font-black tracking-wide text-sky-200">
                {isFrench
                  ? `GRAND TOTAL GÉNÉRAL • ${schoolProfile.schoolName.toUpperCase()}`
                  : `GRAND GENERAL TOTAL • ${schoolProfile.schoolName.toUpperCase()}`}
              </h3>
              <p className="text-xs text-sky-100">
                Consolidation globale de tous les niveaux scolaires (Primaire, Collège, Lycée) pour le{' '}
                {trimester}
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs text-sky-300">Élèves évalués • Classes</div>
              <div className="text-xl font-black">
                {stats.totalStudents} • {stats.totalClasses}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
            <div className="bg-slate-800/60 border border-slate-700 rounded-lg p-3">
              <span className="text-xs text-sky-300 block mb-1">Moyenne Sciences</span>
              <span className="text-lg font-bold text-white">{formatAverage(stats.sciencesStudentCount, stats.sciencesAvg)}{stats.sciencesStudentCount > 0 ? ' / 20' : ''}</span>
            </div>

            <div className="bg-slate-800/60 border border-slate-700 rounded-lg p-3">
              <span className="text-xs text-amber-300 block mb-1">Moyenne Littérature</span>
              <span className="text-lg font-bold text-white">{formatAverage(stats.literatureStudentCount, stats.literatureAvg)}{stats.literatureStudentCount > 0 ? ' / 20' : ''}</span>
            </div>

            <div className="bg-slate-800/60 border border-slate-700 rounded-lg p-3">
              <span className="text-xs text-emerald-300 block mb-1">Moyenne EPS</span>
              <span className="text-lg font-bold text-white">{formatAverage(stats.epsStudentCount, stats.epsAvg)}{stats.epsStudentCount > 0 ? ' / 20' : ''}</span>
            </div>

            <div className="bg-amber-400 text-amber-950 rounded-lg p-3 shadow-md">
                <span className="text-xs font-bold block mb-1 text-amber-950 uppercase">
                Moyenne Générale École
              </span>
              <span className="text-xl font-black">{formatAverage(stats.totalStudents, stats.generalAvg)}{stats.totalStudents > 0 ? ' / 20' : ''}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
