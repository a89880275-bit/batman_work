unit OnCareEmrDemoMain;
interface
procedure RunDemo;
implementation
uses Windows, SysUtils, Classes, IniFiles, ShellAPI, OnCareDeptInfo, OnCareEmrLink;
procedure RunDemo;
var C: TIniFile; Code,Name,IP,PC: string; Lines:TStringList;
begin
 if ParamCount<1 then begin WriteLn('Pass a separate scratch UTF-8 file path.');Exit;end;
 if SameText(ExpandFileName(ParamStr(1)),'C:\DEV\TEMP\DEPT_INFO.txt') then begin WriteLn('The real EMR CP949 path is forbidden for the legacy writer.');Exit;end;
 C:=TIniFile.Create(ExtractFilePath(ParamStr(0))+'OnCareEmrConfig.ini');
 Lines:=TStringList.Create;
 try
  WriteLn('LEGACY UTF-8 DEMO ONLY. No real hospital information.');
  Write('Synthetic department code: ');ReadLn(Code);Write('Synthetic department name: ');ReadLn(Name);
  Write('Synthetic IP (example 192.0.2.20): ');ReadLn(IP);Write('Synthetic PC name: ');ReadLn(PC);
  if UpdateDeptInfo(ParamStr(1),Code,Name,IP,PC,C.ReadInteger('OnCare','RetentionDays',30)) then begin
   WriteLn('UTF-8 reference file updated. It does NOT authenticate.');
   Lines.LoadFromFile(ParamStr(1));
   if Copy(Lines.Text,1,3)=#$EF#$BB#$BF then WriteLn(UTF8Decode(Copy(Lines.Text,4,MaxInt))) else WriteLn('Invalid UTF8 BOM');
  end else WriteLn('File update failed; original file preserved.');
  WriteLn('Start node scripts/emr-demo.mjs separately for mock authentication.');
  ShellExecute(0,'open','http://127.0.0.1:4486/',nil,nil,SW_SHOWNORMAL);
 except WriteLn('Demo failed. No change to EMR.');end;
 Lines.Free;C.Free;
end;
end.
