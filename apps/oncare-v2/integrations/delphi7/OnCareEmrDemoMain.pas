unit OnCareEmrDemoMain;
interface
procedure RunDemo;
implementation
uses Windows, SysUtils, Classes, IniFiles, ShellAPI, OnCareDeptInfo, OnCareEmrLink;
procedure RunDemo;
var C: TIniFile; Code,Name,IP,PC: string; Lines:TStringList;
begin
 C:=TIniFile.Create(ExtractFilePath(ParamStr(0))+'OnCareEmrConfig.ini');
 Lines:=TStringList.Create;
 try
  WriteLn('DEVELOPMENT TEST ONLY. No real hospital information.');
  Write('Synthetic department code: ');ReadLn(Code);Write('Synthetic department name: ');ReadLn(Name);
  Write('Synthetic IP (example 192.0.2.20): ');ReadLn(IP);Write('Synthetic PC name: ');ReadLn(PC);
  if UpdateDeptInfo(C.ReadString('OnCare','DeptInfoPath','C:DEVTEMPDEPT_INFO.txt'),Code,Name,IP,PC,C.ReadInteger('OnCare','RetentionDays',30)) then begin
   WriteLn('UTF-8 reference file updated. It does NOT authenticate.');
   Lines.LoadFromFile(C.ReadString('OnCare','DeptInfoPath','C:DEVTEMPDEPT_INFO.txt'));
   if Copy(Lines.Text,1,3)=#$EF#$BB#$BF then WriteLn(UTF8Decode(Copy(Lines.Text,4,MaxInt))) else WriteLn('Invalid UTF8 BOM');
  end else WriteLn('File update failed; original file preserved.');
  WriteLn('Start node scripts/emr-demo.mjs separately for mock authentication.');
  ShellExecute(0,'open','http://127.0.0.1:4486/',nil,nil,SW_SHOWNORMAL);
 except WriteLn('Demo failed. No change to EMR.');end;
 Lines.Free;C.Free;
end;
end.
